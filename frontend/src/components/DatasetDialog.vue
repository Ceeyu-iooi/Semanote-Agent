<script setup>
import {ref} from "vue";
const props=defineProps({busy:Boolean});
const emit=defineEmits(["upload"]);
const dialog=ref(),picker=ref(),files=ref([]),over=ref(false),error=ref("");
function add(list){
  over.value=false;
  error.value="";
  for(const file of list){
    if(!/\.(pdf|docx|txt|csv|md)$/i.test(file.name)){error.value="请选择支持的文件格式";continue}
    if(!files.value.some(f=>f.name===file.name&&f.size===file.size&&f.lastModified===file.lastModified)) files.value.push(file);
  }
}
function open(initial=[]){
  if(props.busy)return;
  files.value=[]; add(initial); dialog.value.showModal();
}
defineExpose({open});
</script>
<template>
  <dialog ref="dialog" class="workspace-dialog dataset" aria-labelledby="dataset-title">
    <form @submit.prevent="dialog.close();emit('upload',files.slice())" @dragover.prevent="over=true" @drop.prevent="add($event.dataTransfer.files)" @dragleave="!$event.currentTarget.contains($event.relatedTarget) && (over=false)">
      <header><h2 id="dataset-title">导入数据集</h2><button class="close-button" type="button" aria-label="关闭" @click="dialog.close()">×</button></header>
      <div class="dialog-body">
        <button type="button" class="drop-pad" :class="{over,filled:files.length}" @click="picker.click()">
          <span class="folder-art"><i>PDF</i><i>CSV</i><i>DOCX</i></span>
          <strong>{{over?'松开以添加文件':'拖入文件，或点击选择'}}</strong>
          <small>PDF · CSV · TXT · Word (.docx) · Markdown</small>
        </button>
        <input ref="picker" hidden type="file" multiple accept=".txt,.md,.docx,.pdf,.csv" @change="add($event.target.files);$event.target.value=''"/>
        <p v-if="error" role="alert">{{error}}</p>
        <div v-for="(file,i) in files" class="job-line" :key="file.name+i">
          <i class="sheet-icon" :class="file.name.split('.').pop().toLowerCase()"/><span>{{file.name}}</span>
          <small>{{(file.size/1024).toFixed(1)}} KB</small><button type="button" class="icon-button" :aria-label="'移除'+file.name" @click="files.splice(i,1)">×</button>
        </div>
      </div>
      <footer><button type="button" class="btn btn-outline-primary" @click="dialog.close()">取消</button>
        <button class="btn btn-primary" :disabled="busy||!files.length">导入{{files.length?' '+files.length+' 个文件':''}}</button></footer>
    </form>
  </dialog>
</template>