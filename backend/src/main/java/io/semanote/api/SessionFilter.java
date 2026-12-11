package io.semanote.api;

import io.semanote.service.CollaborationService;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.stereotype.Component;
import org.springframework.core.annotation.Order;
import org.springframework.web.filter.OncePerRequestFilter;

/** Reject unauthenticated APIs and reserve workspace administration for administrators. */
@Component
@Order(20)
public class SessionFilter extends OncePerRequestFilter {
    private final CollaborationService collaboration;
    private final AtomicInteger attempts=new AtomicInteger();
    private long window=System.currentTimeMillis();
    public SessionFilter(CollaborationService collaboration){this.collaboration=collaboration;}
    private synchronized boolean allowLogin() {
        long now=System.currentTimeMillis(); if(now-window>60000){window=now;attempts.set(0);}
        return attempts.incrementAndGet()<=30;
    }
    @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain) throws ServletException,IOException {
        String path=request.getServletPath();
        if(!collaboration.enabled || !path.startsWith("/api/")){chain.doFilter(request,response);return;}
        response.setHeader("Cache-Control","no-store");
        if(path.equals("/api/v1/health")){chain.doFilter(request,response);return;}
        if(path.equals("/api/v1/auth/login")){
            if(!allowLogin()){reject(response,429,"登录尝试较多，请稍后重试。");return;}
            chain.doFilter(request,response);return;
        }
        var user=collaboration.authenticate(request);
        if(user==null){reject(response,401,"请登录后继续。");return;}
        // Shared workspace functions are available to every authenticated member.
        // Assignment dispatch and account administration enforce roles in the service.
        chain.doFilter(request,response);
    }
    private void reject(HttpServletResponse response,int status,String message) throws IOException {
        response.setStatus(status);response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"error\":{\"code\":\"accessDenied\",\"message\":\""+message+"\"}}");
    }
}
