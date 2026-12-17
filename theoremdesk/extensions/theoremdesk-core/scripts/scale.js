const {Index}=require('../out/retrieval');
const os=require('os');
async function measure(n){
 const papers=new Map(),chunks=[],vectors=[];
 for(let i=0;i<n;i++){
  const paper=String(i>>3);
  papers.set(paper,{key:paper,title:'Study '+paper,authors:['Test']});
  chunks.push({paper,page:i%8+1,text:'Technical note '+i+' on '+(i%3?'KdV':'QSC')+' equation ('+i+'.1)'});
  const v=new Float32Array(1024); v[i%1024]=1;
  vectors.push(v);
 }
 const idx=new Index(papers,chunks,vectors), times=[];
 for(let i=0;i<=20;i++){
  const start=performance.now();
  await idx.rank('QSC ('+i+'.1)',vectors[i],{mode:'hybrid'});
  times.push(performance.now()-start);
 }
 const cold=times.shift(); times.sort((a,b)=>a-b);
 console.log(JSON.stringify({n,cpu:os.cpus()[0].model,cold,p50:times[9],p95:times[18],rss:process.memoryUsage().rss}));
}
measure(+process.argv[2]);
