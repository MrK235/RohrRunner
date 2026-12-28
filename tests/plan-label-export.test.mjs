import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const pdfSource=readFileSync(new URL('../src/plan-pdf.js',import.meta.url),'utf8');
const exportPlan = (context, background) => context.window.RohrRunnerPlanPdf.create({project:context.project,renderViewport:context.renderViewport,pdfPage:context.pdfPage,hasPlan:background,currentResult:context.project.lastResult,version:''},{sourceBytes:context.projectPdfBytes,edgePoints:context.edgePoints,layoutLabels:(scale,bounds)=>context.layoutNetworkLabels(bounds),format:context.format},background);

test('Plan-PDF führt alle Dimensionen lesbar und mehrseitig auf, auch mit Grundriss',async()=>{
  for(const background of [false,true]){
    const pages=[],font={widthOfTextAtSize:(text,size)=>text.length*size*.5};
    const doc={addPage(size){const page={size,text:[],lines:[],drawText(text,options){this.text.push({text,...options})},drawLine(options){this.lines.push(options)},drawRectangle(){},drawCircle(){},drawPage(){}};pages.push(page);return page},embedFont:async()=>font,setTitle(){},setCreator(){},setProducer(){},embedPage:async()=>({}),save:async()=>new Uint8Array([1])};
    const PDFLib={PDFDocument:{create:async()=>doc,load:async()=>({getPage:()=>({})})},StandardFonts:{Helvetica:'regular',HelveticaBold:'bold'},rgb:(...values)=>values};
    const nodes=[],edges=[],entries=[];
    for(let i=0;i<140;i++){
      const a={id:`a${i}`,name:`T-${i}`,type:'junction',x:i,y:0},b={id:`b${i}`,name:`Kühlstelle-${i}`,type:'endpoint',x:i,y:5};nodes.push(a,b);
      const edge={id:`e${i}`,from:a.id,to:b.id,points:[a,b]};edges.push(edge);entries.push({edge,text:`${i+10}×1 mm`});
    }
    const sandbox={window:{PDFLib},PDFLib,project:{name:'Test',nodes,edges,settings:{},lastResult:{totalCoolingKW:0}},renderViewport:{width:1200,height:800},pdfPage:background?{rotate:0,view:[0,0,1200,800]}:null,pdfBytes:background?new Uint8Array([1]):null,projectPdfBytes:async()=>new Uint8Array([1]),baseScale:1,zoom:1,dirty:false,edgePoints:edge=>edge.points,layoutNetworkLabels:bounds=>{assert.ok(bounds.right>bounds.left);return{annotations:[{key:'dimension',text:'15×1 mm',x:10,y:15,leader:null},{key:'dimension',text:'18×1 mm',x:20,y:25,leader:{x:20,y:5}},{key:'length',text:'2,0 m',x:30,y:15,leader:null}],nodeLabels:new Map(),dimensionEntries:entries}},format:n=>String(n),document:{querySelector:()=>null}};
    runInContext(pdfSource,createContext(sandbox));
    await exportPlan(sandbox,background);
    assert.equal(pages[0].lines.filter(line=>line.thickness===.7).length,1,'nur die verlegte Dimension erhält eine Zuordnungslinie');
    assert.ok(pages.length>=3);
    const list=pages.slice(1).flatMap(page=>page.text);
    for(const entry of entries)assert.ok(list.some(item=>item.text.includes(entry.text)),entry.text);
    for(const page of pages.slice(1))for(const item of page.text){assert.ok(item.y>=0&&item.y<page.size[1]);assert.ok(item.x+font.widthOfTextAtSize(item.text,item.size)<=page.size[0]-27)}
  }
});

test('Plan-PDF wird mit der eingebundenen PDF-Bibliothek erzeugt und geöffnet',async()=>{
  const context=createContext({TextEncoder,TextDecoder,setTimeout,clearTimeout});
  runInContext(readFileSync(new URL('../vendor/pdf-lib/pdf-lib.min.js',import.meta.url),'utf8'),context);
  const PDFLib=context.PDFLib,sourceBytes=await runInContext('(async()=>{const doc=await PDFLib.PDFDocument.create();doc.addPage([1200,800]).drawText("Grundriss");return doc.save()})()',context);
  for(const background of [false,true]){
    const nodes=[{id:'a',name:'Start',type:'start',x:10,y:10},{id:'b',name:'Kühlstelle',type:'endpoint',x:100,y:10}],edge={id:'e',from:'a',to:'b',points:[{x:10,y:10},{x:100,y:10}]};
    Object.assign(context,{window:{PDFLib},project:{name:'Test',nodes,edges:[edge],settings:{},lastResult:{totalCoolingKW:2}},renderViewport:{width:1200,height:800},pdfPage:background?{rotate:0,view:[0,0,1200,800]}:null,pdfBytes:background?sourceBytes:null,projectPdfBytes:async()=>sourceBytes,baseScale:1,zoom:1,dirty:false,edgePoints:item=>item.points,layoutNetworkLabels:()=>({annotations:[],nodeLabels:new Map(),dimensionEntries:[{edge,text:'16×1 / 10×1 mm'}]}),format:n=>String(n),document:{querySelector:()=>null}});
    runInContext(pdfSource,context);
    const bytes=await exportPlan(context,background),opened=await PDFLib.PDFDocument.load(bytes);
    assert.equal(opened.getPageCount(),2);
    assert.equal(opened.getTitle(),'Test · Rohrnetz');
  }
});
