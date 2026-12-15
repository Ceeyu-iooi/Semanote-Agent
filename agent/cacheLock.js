/** Serialize same-key cache publication across bridge processes; never retries inference. */
import { open, mkdir, readFile, stat, unlink, rmdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
const STALE_RECLAIM_MS = 5000;
export async function lockCache(path, timeoutMs) {
  const lockPath=path+'.lock', reclaimPath=lockPath+'.reclaim', token=randomUUID(), started=Date.now();
  await mkdir(dirname(path),{recursive:true});
  for (;;) {
    try {
      const file=await open(lockPath,'wx',0o600);
      try {
        await file.writeFile(JSON.stringify({pid:process.pid,token}));
      } catch (writeError) {
        await file.close().catch(()=>{});
        await unlink(lockPath).catch(()=>{});
        throw writeError;
      }
      await file.close();
      return async()=>{try{const owner=JSON.parse(await readFile(lockPath,'utf8'));if(owner.token===token)await unlink(lockPath);}catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError))throw e;}};
    } catch(error) {
      if(error.code!=='EEXIST')throw error;
      // Reclaimers serialize too: a second waiter must not unlink a newly acquired lock.
      let reclaiming=false;
      try {
        await mkdir(reclaimPath); reclaiming=true;
        try {
          const owner=JSON.parse(await readFile(lockPath,'utf8'));
          if(Number.isInteger(owner.pid)&&owner.pid>0){
            let alive=true;try{process.kill(owner.pid,0);}catch(e){alive=e.code!=='ESRCH';}
            if(!alive)await unlink(lockPath);
          }
        } catch(parseError) {
          if(parseError instanceof SyntaxError){
            const info=await stat(lockPath).catch(()=>null);
            if(info&&Date.now()-info.mtimeMs>STALE_RECLAIM_MS)await unlink(lockPath).catch(()=>{});
          } else if(parseError.code!=='ENOENT') throw parseError;
        }
      }catch(e){
        if(e.code==='EEXIST'){
          const info=await stat(reclaimPath).catch(()=>null);
          if(info&&Date.now()-info.mtimeMs>STALE_RECLAIM_MS)await rmdir(reclaimPath).catch(()=>{});
        } else if(e.code!=='ENOENT') throw e;
      }
      finally{if(reclaiming)await rmdir(reclaimPath).catch(()=>{});}
      if(Date.now()-started>timeoutMs){const error=new Error('缓存正在由其他任务处理，请稍后重试。');error.code='cacheBusy';throw error;}
      await new Promise(resolve=>setTimeout(resolve,50));
    }
  }
}
