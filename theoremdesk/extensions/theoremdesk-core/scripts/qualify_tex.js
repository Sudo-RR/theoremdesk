// Run with the absolute TeX binary directory, outside the installed bundle.
const fs = require('fs'), path = require('path'), os = require('os');
const {createAgentTools} = require('../out/agentTools');
const bin = path.resolve(process.argv[2]);
const docs = [
 ['multi','pdflatex','',String.raw`\input{part} See \ref{sec:a}.`],
 ['bib','pdflatex','',String.raw`\cite{a}\bibliographystyle{plain}\bibliography{refs}`],
 ['biber','pdflatex','\\usepackage[backend=biber]{biblatex}\\addbibresource{refs.bib}','\\cite{a}\\printbibliography'],
 ['unicode','xelatex','\\usepackage{fontspec}','Café • Größe • naïve'],
 ['lua','lualatex','','Euler $e^{i\\pi}+1=0$'],
 ['slides','pdflatex','\\usepackage{tikz}','\\begin{frame}\\tikz\\draw (0,0)--(1,1);\\end{frame}']
];
async function main() {
 for (const [id,engine,preamble,body] of docs) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'td λ '));
  const write=(f,x)=>fs.writeFileSync(path.join(root,f),x);
  try {
   write('.theoremdesk-tex.json',JSON.stringify({engine}));
   write('refs.bib','@book{a,author={Author, A},title={Example},publisher={Press},year={2020}}');
   write('part.tex','\\section{Part}\\label{sec:a}');
   write('paper test.tex','\\documentclass{'+(id==='slides'?'beamer':'article')+'}'+preamble+'\\begin{document}'+body+'\\end{document}');
   const tool=createAgentTools({root,texBin:bin,sources:[],python:''}).find(t=>t.name==='compile_latex');
   for(const phase of ['clean','warm']) {
    const start=Date.now();
    const report=await tool.run({path:'paper test.tex'},new AbortController().signal);
    const ok=/^Compiled/.test(report)&&!/undefined|Missing character/.test(report)&&fs.existsSync(path.join(root,'paper test.synctex.gz'));
    console.log(id,engine,phase,Date.now()-start,ok?'PASS':report.slice(-420));
    if(!ok){process.exitCode=1;break;}
   }
  } finally {fs.rmSync(root,{recursive:true,force:true});}
 }
}
main();
