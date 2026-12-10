package io.semanote.service;

import com.fasterxml.jackson.databind.JsonNode;
import io.semanote.api.ApiFailure;
import io.semanote.data.WorkspaceRepository;
import jakarta.annotation.PostConstruct;
import jakarta.servlet.http.HttpServletRequest;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/** Server sessions and assignment state machine; credentials never enter business receipts. */
@Service
@org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization
public class CollaborationService {
    private final WorkspaceRepository repository;
    private final TransactionTemplate transaction;
    public final boolean enabled;
    private final String bootstrapPassword;
    private final SecureRandom random = new SecureRandom();
    public CollaborationService(WorkspaceRepository repository, PlatformTransactionManager manager,
            @Value("${semanote.auth-enabled:false}") boolean enabled,
            @Value("${semanote.bootstrap-password:}") String bootstrapPassword) {
        this.repository=repository; this.transaction=new TransactionTemplate(manager);
        this.enabled=enabled; this.bootstrapPassword=bootstrapPassword;
    }
    @PostConstruct public void bootstrap() {
        if (!enabled) return;
        if (repository.jdbc().queryForObject("SELECT COUNT(*) FROM workspaceUser", Long.class)==0) {
            validatePassword(bootstrapPassword);
            repository.jdbc().update("INSERT INTO workspaceUser(id,username,passwordHash,role,createdAt) VALUES (?,?,?,?,?)",
                    WorkspaceService.identity(), "admin", passwordHash(bootstrapPassword), "admin", WorkspaceService.now());
        }
    }
    public Map<String,Object> current() {
        if (!enabled) return Map.of("id","local","username","本机工作区","role","admin","authEnabled",false);
        if (!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attributes)) return null;
        Object user=attributes.getRequest().getAttribute("semanote.user");
        if (user==null) throw new ApiFailure(401,"loginRequired","请登录后继续。");
        @SuppressWarnings("unchecked") Map<String,Object> result=(Map<String,Object>)user;
        return result;
    }
    public boolean administrator() { var user=current(); return user==null || "admin".equals(user.get("role")); }
    public void requireAdmin() { if (!administrator()) denied(); }
    public static void denied() { throw new ApiFailure(403,"accessDenied","当前账号无权执行此操作。"); }
    public Map<String,Object> authenticate(HttpServletRequest request) {
        if (!enabled) return current();
        String token="";
        if (request.getCookies()!=null) for (var cookie:request.getCookies()) if ("semanote_session".equals(cookie.getName())) token=cookie.getValue();
        if (!token.matches("[a-f0-9]{64}")) return null;
        var rows=repository.jdbc().queryForList("SELECT u.id,u.username,u.role FROM workspaceSession s JOIN workspaceUser u ON u.id=s.userId WHERE s.tokenHash=? AND s.expiresAt>? AND u.active=TRUE", digest(token), Instant.now().toEpochMilli());
        if (rows.isEmpty()) return null;
        var user=rows.getFirst(); user.put("authEnabled",true); request.setAttribute("semanote.user",user); return user;
    }
    public String login(JsonNode body) {
        String username=body.path("username").asText(""); String password=body.path("password").asText("");
        if (username.length()>64 || password.length()>256) throw new ApiFailure(401,"invalidLogin","账号或密码不正确。");
        var rows=repository.jdbc().queryForList("SELECT * FROM workspaceUser WHERE username=? AND active=TRUE",username);
        // Missing users still pay password derivation cost to reduce username timing disclosure.
        String stored=rows.isEmpty()? dummyHash:rows.getFirst().get("passwordHash").toString();
        if (!verify(password,stored) || rows.isEmpty()) throw new ApiFailure(401,"invalidLogin","账号或密码不正确。");
        byte[] bytes=new byte[32]; random.nextBytes(bytes); String token=HexFormat.of().formatHex(bytes);
        repository.jdbc().update("DELETE FROM workspaceSession WHERE expiresAt<=?",Instant.now().toEpochMilli());
        repository.jdbc().update("INSERT INTO workspaceSession(tokenHash,userId,expiresAt) VALUES (?,?,?)",digest(token),rows.getFirst().get("id"),Instant.now().plusSeconds(28800).toEpochMilli());
        return token;
    }
    private final String dummyHash=passwordHash("not-a-real-account-password");
    public void logout(HttpServletRequest request) {
        if(request.getCookies()!=null) for(var cookie:request.getCookies()) if("semanote_session".equals(cookie.getName())) repository.jdbc().update("DELETE FROM workspaceSession WHERE tokenHash=?",digest(cookie.getValue()));
    }
    public List<Map<String,Object>> users() { requireAdmin(); return repository.jdbc().queryForList("SELECT id,username,role,active,createdAt FROM workspaceUser ORDER BY username"); }
    public Object createUser(JsonNode body) {
        requireAdmin(); String username=body.path("username").asText(""); String password=body.path("password").asText(""); String role=body.path("role").asText("");
        if(!username.matches("[A-Za-z0-9_.-]{3,64}") || !Set.of("admin","annotator","reviewer").contains(role)) throw new ApiFailure(400,"invalidUser","账号需为 3–64 位英文、数字或 ._-，请选择有效角色。");
        validatePassword(password); String id=WorkspaceService.identity();
        try { repository.jdbc().update("INSERT INTO workspaceUser(id,username,passwordHash,role,createdAt) VALUES (?,?,?,?,?)",id,username,passwordHash(password),role,WorkspaceService.now()); }
        catch(org.springframework.dao.DuplicateKeyException exception) { throw new ApiFailure(409,"duplicateUser","该账号已存在。"); }
        return Map.of("id",id,"username",username,"role",role);
    }
    public String scope(String alias) {
        var user=current(); if(user==null || "admin".equals(user.get("role"))) return "1=1";
        // The only interpolated value is an internally generated UUID, never a request parameter.
        String id=user.get("id").toString(); if(!id.matches("[a-f0-9-]{36}")) denied();
        return "EXISTS (SELECT 1 FROM annotationAssignment a WHERE a.documentId="+alias+".id AND (a.assigneeId='"+id+"' OR a.reviewerId='"+id+"'))";
    }
    public void requireRead(String documentId) {
        if(administrator()) return;
        if(repository.jdbc().queryForObject("SELECT COUNT(*) FROM textDocument d WHERE d.id=? AND "+scope("d"),Long.class,documentId)==0) denied();
    }
    public void requireWrite(String documentId) {
        if(administrator()) return;
        var user=current();
        if(repository.jdbc().queryForObject("SELECT COUNT(*) FROM annotationAssignment WHERE documentId=? AND assigneeId=? AND state IN ('assigned','returned')",Long.class,documentId,user.get("id"))==0) denied();
    }
    public Map<String,Boolean> permissions(String documentId) {
        boolean admin=administrator();
        boolean annotate=admin || repository.jdbc().queryForObject("SELECT COUNT(*) FROM annotationAssignment WHERE documentId=? AND assigneeId=? AND state IN ('assigned','returned')",Long.class,documentId,current().get("id"))>0;
        return Map.of("annotate",annotate,"editSource",admin);
    }
    /** Called inside snapshot transaction; serializes save with submit/accept transitions. */
    public void lockWrite(String documentId) {
        if(administrator()) return;
        var user=current();
        var rows=repository.jdbc().queryForList("SELECT assigneeId,state FROM annotationAssignment WHERE documentId=? FOR UPDATE",documentId);
        if(rows.isEmpty() || !user.get("id").equals(rows.getFirst().get("assigneeId")) || !Set.of("assigned","returned").contains(rows.getFirst().get("state"))) denied();
    }
    public Object assignments() {
        return repository.jdbc().queryForList("SELECT a.*,d.title,u.username AS assigneeName,r.username AS reviewerName FROM annotationAssignment a JOIN textDocument d ON d.id=a.documentId JOIN workspaceUser u ON u.id=a.assigneeId JOIN workspaceUser r ON r.id=a.reviewerId WHERE "+scope("d")+" ORDER BY a.updatedAt DESC");
    }
    public Object assign(JsonNode body) {
        requireAdmin(); String documentId=WorkspaceService.requiredText(body,"documentId"), assigneeId=WorkspaceService.requiredText(body,"assigneeId"),reviewerId=WorkspaceService.requiredText(body,"reviewerId");
        if(assigneeId.equals(reviewerId)) throw new ApiFailure(400,"selfReview","标注员和验收员须为不同账号。");
        repository.one("SELECT id FROM textDocument WHERE id=? AND archived=FALSE",documentId);
        repository.one("SELECT id FROM workspaceUser WHERE id=? AND active=TRUE AND role IN ('annotator','admin')",assigneeId);
        repository.one("SELECT id FROM workspaceUser WHERE id=? AND active=TRUE AND role IN ('reviewer','admin')",reviewerId);
        String id=WorkspaceService.identity();
        try { repository.jdbc().update("INSERT INTO annotationAssignment(id,documentId,assigneeId,reviewerId,state,rowVersion,updatedAt) VALUES (?,?,?,?,'assigned',1,?)",id,documentId,assigneeId,reviewerId,WorkspaceService.now()); }
        catch(org.springframework.dao.DuplicateKeyException exception) {throw new ApiFailure(409,"alreadyAssigned","该文本已有任务，请在现有任务中继续。");}
        return Map.of("id",id);
    }
    public Object transition(String id, JsonNode body) {
        var user=current(); if(user==null) denied();
        String action=body.path("action").asText(""); String note=body.path("note").asText("").strip();
        if(note.length()>1000) throw new ApiFailure(400,"invalidNote","验收意见不能超过 1000 个字符。");
        return transaction.execute(status->{
            var assignment=repository.one("SELECT * FROM annotationAssignment WHERE id=? FOR UPDATE",id);
            if(((Number)assignment.get("rowVersion")).longValue()!=WorkspaceService.expectedVersion(body)) throw new ApiFailure(409,"versionConflict","任务已变化，请刷新后重试。");
            String state=assignment.get("state").toString(); String next;
            String snapshotId=Objects.toString(assignment.get("snapshotId"),"");
            if("submit".equals(action)) {
                if(!user.get("id").equals(assignment.get("assigneeId"))) denied();
                if(!Set.of("assigned","returned").contains(state)) throw new ApiFailure(409,"invalidTransition","当前任务不能提交。");
                var document=repository.one("SELECT * FROM textDocument WHERE id=? AND archived=FALSE FOR UPDATE",assignment.get("documentId"));
                snapshotId=Objects.toString(document.get("currentSnapshotId"),"");
                repository.one("SELECT id FROM annotationSnapshot WHERE id=? AND documentId=? AND revisionId=?",snapshotId,assignment.get("documentId"),document.get("currentRevisionId"));
                next="submitted";
            } else {
                if(!user.get("id").equals(assignment.get("reviewerId"))) denied();
                if(!"submitted".equals(state) || !Set.of("accept","return").contains(action)) throw new ApiFailure(409,"invalidTransition","请审阅已提交的任务。");
                if("return".equals(action) && note.isEmpty()) throw new ApiFailure(400,"noteRequired","退回时请填写修改意见。");
                next="accept".equals(action)?"accepted":"returned";
            }
            repository.jdbc().update("UPDATE annotationAssignment SET state=?,snapshotId=?,reviewNote=?,rowVersion=rowVersion+1,updatedAt=? WHERE id=?",next,snapshotId,note,WorkspaceService.now(),id);
            repository.jdbc().update("INSERT INTO assignmentEvent(id,assignmentId,actorId,fromState,toState,snapshotId,note,createdAt) VALUES (?,?,?,?,?,?,?,?)",WorkspaceService.identity(),id,user.get("id"),state,next,snapshotId,note,WorkspaceService.now());
            return Map.of("id",id,"state",next);
        });
    }
    public Object events(String id) {
        var assignment=repository.one("SELECT documentId FROM annotationAssignment WHERE id=?",id); requireRead(assignment.get("documentId").toString());
        return repository.jdbc().queryForList("SELECT e.*,u.username FROM assignmentEvent e JOIN workspaceUser u ON u.id=e.actorId WHERE assignmentId=? ORDER BY createdAt,id",id);
    }
    private static void validatePassword(String value) { if(value.length()<12 || value.length()>256) throw new ApiFailure(400,"weakPassword","密码需为 12–256 个字符。"); }
    private static String derive(String password,byte[] salt) {
        try { return HexFormat.of().formatHex(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(new PBEKeySpec(password.toCharArray(),salt,210000,256)).getEncoded()); }
        catch(Exception exception) { throw new IllegalStateException("Password derivation unavailable"); }
    }
    private static String passwordHash(String password) { byte[] salt=new byte[16]; new SecureRandom().nextBytes(salt); return HexFormat.of().formatHex(salt)+":"+derive(password,salt); }
    private static boolean verify(String password,String stored) { var parts=stored.split(":"); return MessageDigest.isEqual(derive(password,HexFormat.of().parseHex(parts[0])).getBytes(java.nio.charset.StandardCharsets.US_ASCII),parts[1].getBytes(java.nio.charset.StandardCharsets.US_ASCII)); }
    private static String digest(String token) { try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(java.nio.charset.StandardCharsets.UTF_8))); } catch(Exception exception){throw new IllegalStateException(exception);} }
}
