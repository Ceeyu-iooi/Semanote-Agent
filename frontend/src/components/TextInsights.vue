<script setup>
import { computed, ref, watch } from 'vue';
import { taskNames, entityNames, labelNames } from '../api.js';
import FrequencyDetails from './FrequencyDetails.vue';

const props=defineProps({doc:Object, initialTask:String});
defineEmits(['back','locate']);
const filter=ref(''), page=ref(1), task=ref(props.initialTask || 'ner');
const snapshot=computed(()=>props.doc.snapshot);
const layers=computed(()=>Object.entries(snapshot.value?.layers||{}).filter(([,layer])=>layer.status==='success'));
const rows=computed(()=>layers.value.flatMap(([key,layer])=>(layer.result?.items||[]).map(item=>({
  key,item,label:entityNames[item.label]||labelNames[item.label]||item.label||'—',
  text:item.itemText||[item.subject?.itemText,item.object?.itemText].filter(Boolean).join(' → ')||JSON.stringify(item.roles||item),
  range:(item.spans||[]).map(span=>'['+span.start+', '+span.end+')').join(' ')
}))));
const category=ref('');
const filtered=computed(()=>rows.value.filter(row=>!filter.value||filter.value===row.key));
const categories=computed(()=>[...new Set(filtered.value.map(row=>row.label))]);
const visible=computed(()=>filtered.value.filter(row=>!category.value||category.value===row.label));
watch([filter,()=>props.doc.id],()=>category.value='');
watch([category,()=>props.doc.id],()=>page.value=1);
const types=computed(()=>['keywords','pos','ner','sentiment','intent','errors'].filter(key=>rows.value.some(row=>row.key===key)));
watch(types,keys=>{if(!keys.includes(task.value))task.value=keys[0]}, {immediate:true});
const details=computed(()=>rows.value.filter(row=>row.key===task.value).map(({item},index)=>({item,index})));
watch(filter,()=>page.value=1);
function download(){
  // Quoting alone does not stop spreadsheets from interpreting formula prefixes.
  const cell=value=>'"'+String(value).replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"';
  const lines=[['图层','类别','内容','码点区间','条目 JSON','快照'],...visible.value.map(r=>[taskNames[r.key],r.label,r.text,r.range,JSON.stringify(r.item),props.doc.currentSnapshotId])];
  const url=URL.createObjectURL(new Blob(['\ufeff'+lines.map(line=>line.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='annotations-'+props.doc.currentSnapshotId+'.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
</script>
<template>
<section class="text-insights">
  <header class="section-header"><h1>{{doc.title}}</h1><button class="btn btn-primary" @click="$emit('back')">打开标注工作区</button></header>
  <p v-if="!snapshot">保存当前修订的标注后，可查看统计并导出表格。</p>
  <template v-else>
    <div class="team-counts"><article v-for="(n,key) in {'原文字符':Array.from(doc.revision.textBody).length,'已保存图层':layers.length,'标注条目':rows.length,'实体条目':rows.filter(r=>r.key==='ner').length}" :key="key">{{key}}<strong>{{n.toLocaleString()}}</strong></article></div>
    <section class="surface" v-if="types.length">
      <h2>标注详情</h2>
      <div v-slide class="segments"><button v-for="key in types" :key="key" :aria-pressed="task===key" @click="task=key">{{taskNames[key]}}</button></div>
      <FrequencyDetails :key="task" :task="task" :rows="details" :tokens="snapshot?.layers?.segmentation?.result?.items" :focused-ids="[]" @focus="$emit('locate',{task,itemId:$event.itemId,focusStart:$event.focusStart})"/>
    </section>
    <section class="surface">
      <header class="person-row"><h2>结构化结果 · {{visible.length}}</h2>
        <details class="export-choices"><summary class="btn btn-primary">导出 ⌄</summary><div><button class="btn btn-primary" :disabled="!visible.length" @click="download">导出筛选结果 CSV</button><a :href="'/api/v1/documents/'+doc.id+'/exports/'+doc.currentSnapshotId+'?format=json'">完整 JSON ↗</a></div></details>
      </header>
      <div class="table-responsive"><table class="table"><thead><tr><th><select aria-label="筛选图层" v-model="filter"><option value="">全部图层</option><option v-for="[key] in layers" :key="key" :value="key">{{taskNames[key]}}</option></select></th><th><select v-model="category" aria-label="筛选类别"><option value="">全部类别</option><option v-for="name in categories" :value="name">{{name}}</option></select></th><th>内容</th><th>码点区间</th><th>结构</th></tr></thead>
        <tbody><tr v-for="r in visible.slice((page-1)*40,page*40)" :key="r.key+r.item.itemId">
          <td>{{taskNames[r.key]}}</td><td><span class="result-label" :style="{'--hue':(r.label.charCodeAt(0)*71+r.label.length*37)%360}">{{r.label}}</span></td>
          <td>{{r.text}}</td><td>{{r.range||'—'}}</td><td><details><summary>JSON</summary><pre>{{JSON.stringify(r.item,null,2)}}</pre></details></td>
        </tr></tbody>
      </table></div>
      <div class="person-row"><button class="text-action" :disabled="page===1" @click="page--">上一页</button>{{page}} / {{Math.max(1,Math.ceil(visible.length/40))}}<button class="text-action" :disabled="page*40>=visible.length" @click="page++">下一页</button></div>
    </section>
  </template>
</section>
</template>