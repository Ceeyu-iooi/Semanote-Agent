<script setup>
import OrbFace from "./OrbFace.vue";
import AppIcon from "./AppIcon.vue";
import {computed,ref,watch,nextTick} from "vue";
import HoverCard from "./HoverCard.vue";
const props=defineProps({submission:Object, recentImports:Array,jobs:Array,currentJob:Object,progress:Object,importing:Boolean});
defineEmits(["queue"]);
const active=computed(()=>props.jobs.filter(job=>["queued","running"].includes(job.state)));
const chunks=job=>job.id===props.currentJob?.id?props.currentJob.progress??job.progress:job.progress;
const percent=computed(()=>props.progress?.total ? Math.floor(props.progress.completed*100/props.progress.total):null);

const card=ref(), finished=ref(false);
const rows=computed(()=>finished.value?props.jobs.filter(job=>!["running","queued"].includes(job.state)).slice(0,12):active.value);
function ratio(job) {
  const p=chunks(job);
  if(job.state==="success") return 100;
  return p?.totalChunks ? Math.floor(100*(p.completedChunks||0)/p.totalChunks) : 0;
}
watch(()=>[props.submission?.start,props.progress?.name],async ([start,file],[last,prev])=>{
  if((start && last!==start)||(file && prev!==file)){
    finished.value=false;
    await nextTick();
    card.value?.show(true);
  }
});
</script>
<template>
  <div class="orb-anchor" :class="{working:importing||active.length||submission}">
    <HoverCard ref="card" center :label="'任务进度，'+active.length+' 项自动标注'">
      <template #trigger><OrbFace/></template>
      <template #default="{close}">
        <div class="activity-list">
          <div class="switcher" v-slide><button v-for="mode in [false,true]" :aria-pressed="finished===mode" @click="finished=mode">{{mode?'已完成':'进行中'}}</button></div>
          <div class="activity-feed">
            <div v-if="!finished&&importing" class="activity-row">
              <i class="sheet-icon"/><span>{{progress?.name||'准备导入'}}<small>{{progress?.total?progress.completed+' / '+progress.total+' 份':'正在读取文本'}}</small></span>
              <b class="import-ring" :style="{'--done':(percent||0)+'%'}">{{percent==null?'…':percent+'%'}}</b>
            </div>
            <div v-if="finished" v-for="file in recentImports" class="activity-row"><i class="sheet-icon"/><span>{{file}}</span>已导入</div>
            <div v-if="submission&&!finished" class="activity-row flowing" :style="{'--done': Math.floor(submission.count/submission.total*100)+'%'}">
              <AppIcon name="layers"/><span>提交标注任务<small>{{submission.count}} / {{submission.total}}</small></span><b>{{Math.floor(submission.count/submission.total*100)}}%</b>
            </div>
            <div v-for="job in rows" :key="job.id" class="activity-row" :class="{flowing:!finished}" :style="{'--done':ratio(job)+'%'}">
              <AppIcon name="jobs"/><span>{{job.title}}<small>{{job.provider}} · {{({queued:'排队中',running:'标注中',success:'已完成',partialFailure:'部分失败',failed:'失败',interrupted:'中断'})[job.state]||job.state}}</small></span>
              <b v-if="chunks(job)?.totalChunks||job.state==='success'">{{ratio(job)}}%</b>
            </div>
            <div v-if="!rows.length&&(finished?!recentImports?.length:!importing&&!submission)" class="inbox-empty">
              <svg width="104" viewBox="0 0 120 98" aria-hidden="true"><circle cx="60" cy="50" r="46" fill="#eeebff"/><rect x="21" y="31" width="78" height="53" rx="10" fill="#9887f8"/><rect x="33" y="12" width="54" height="58" rx="6" fill="#d3caff"/><path d="M42 24h36M42 33h28M42 42h18" stroke="white" stroke-width="4"/><path d="M21 40l39 24 39-24v34q0 10-10 10H31q-10 0-10-10" fill="#b2a6ff"/><path d="M21 78l39-24 39 24q-2 6-10 6H31q-8 0-10-6" fill="#8273ef"/><circle cx="89" cy="25" r="10" fill="#ff8299"/></svg>
              {{finished?'暂无已完成任务':'暂无进行中的任务'}}
            </div>
          </div>
          <button class="btn btn-primary" @click="close();$emit('queue')">查看任务队列 →</button>
        </div>
      </template>
    </HoverCard>
  </div>
</template>
