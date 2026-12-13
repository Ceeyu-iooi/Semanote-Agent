<script setup>
import {computed} from "vue";
import HoverCard from "./HoverCard.vue";
const props=defineProps({jobs:Array,currentJob:Object,progress:Object,importing:Boolean});
defineEmits(["queue"]);
const active=computed(()=>props.jobs.filter(job=>["queued","running"].includes(job.state)));
const chunks=job=>job.id===props.currentJob?.id?props.currentJob.progress:job.progress;
const percent=computed(()=>props.progress?.total ? Math.floor(props.progress.completed*100/props.progress.total):null);
</script>
<template>
  <div class="orb-anchor" :class="{working:importing||active.length}">
    <HoverCard :label="'任务进度，'+active.length+' 项自动标注'">
      <template #trigger>
        <span class="orb-core" aria-hidden="true"><i/><i/></span>
        <span class="orbit" v-for="n in 3" :key="n" aria-hidden="true">
          <i v-for="k in 9" :key="k" :style="{transform:'rotate('+(40*k+n*9)+'deg) translateY('+(19+n)+'px)',opacity:k/10}"/>
        </span>
      </template>
      <template #default="{close}">
        <div class="activity-list">
          <strong>任务进度</strong>
          <div v-if="importing" class="activity-row" :style="{'--done':(percent||0)+'%'}">
            <span>{{progress?.name || '准备导入'}}<small>{{progress?.total ? progress.completed+' / '+progress.total+' 份':'正在读取文本'}}</small></span>
            <b v-if="percent!=null">{{percent}}%</b>
          </div>
          <div v-for="job in active" :key="job.id" class="activity-row" :class="{pending:!chunks(job)?.totalChunks}" :style="{'--done':chunks(job)?.totalChunks ? (chunks(job).completedChunks||0)/chunks(job).totalChunks*100+'%' : '35%'}">
            <span>{{job.title}}<small>{{job.provider}} <template v-if="chunks(job)?.totalChunks">· {{chunks(job).completedChunks||0}} / {{chunks(job).totalChunks}} 块</template></small></span><b>{{job.state==='queued'?'排队中':'标注中'}}</b>
          </div>
          <p v-if="!importing&&!active.length">当前没有进行中的任务</p>
          <button class="text-action" @click="close();$emit('queue')">查看任务队列 →</button>
        </div>
      </template>
    </HoverCard>
  </div>
</template>