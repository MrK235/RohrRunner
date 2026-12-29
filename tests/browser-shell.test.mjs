import test from 'node:test';
import assert from 'node:assert/strict';
import { compactSource } from './helpers/source.mjs';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('Linux-Release erstellt AppImage und DEB und kann bestehende Releases ergänzen', () => {
  const tauri=JSON.parse(read('src-tauri/tauri.conf.json'));
  const packageJson=JSON.parse(read('package.json'));
  const workflow=read('.github/workflows/release.yml');
  assert.ok(tauri.bundle.targets.includes('deb'));
  assert.match(packageJson.scripts['tauri:build:linux'],/--bundles appimage,deb/);
  assert.match(workflow,/workflow_dispatch:/);
  assert.match(workflow,/bundle\/deb\/\*\.deb/);
  assert.match(workflow,/gh release view "\$\{tag\}" --json assets/);
  assert.match(workflow,/grep -Fxq "\$\(basename "\$\{asset\}"\)"/);
  assert.match(workflow,/gh release upload "\$\{tag\}" "\$\{asset\}"/);
  assert.doesNotMatch(workflow,/--clobber/);
});

test('Netz berechnen und Rohrdimensionen erhalten passende Hover-Zustände', () => {
  const dark=read('src/style.css'),light=read('src/theme.css');
  assert.match(dark,/html\[data-theme="dark"\] #calculate:not\(:disabled\):hover\{background:#7aefcb/);
  assert.match(dark,/\.result-size-select:hover,\.result-size-select\.liquid:hover\{background:#2b3942;border-color:#70818b\}/);
  assert.match(light,/html\[data-theme="light"\] \.result-size-select\.liquid:hover,[\s\S]*?background: #e0e6e9; border-color: #9cafb5/);
});

test('Berechnungseingaben erhalten nur im dunklen Design grauen Hover samt passenden Pfeilen', () => {
  const style=read('src/style.css');
  assert.match(style,/html\[data-theme="dark"\] #panelCalculation \.field-unit:hover,html\[data-theme="dark"\] #panelCalculation \.form-grid select:hover\{background:#2b3942/);
  assert.match(style,/#panelCalculation \.field-unit:focus-within,html\[data-theme="dark"\] #panelCalculation \.form-grid select:focus\{border-color:#54cfa9/);
  assert.match(style,/#panelCalculation \.field-unit:hover input\[type="number"\]::-webkit-outer-spin-button\{background-color:#2b3942/);
});

test('Zahlenfeld-Pfeile übernehmen im hellen Design die helle Eingabefläche', () => {
  const dark=read('src/style.css'),light=read('src/theme.css');
  assert.match(dark,/input\[type="number"\]\{color-scheme:dark\}/);
  assert.match(light,/html\[data-theme="light"\] input\[type="number"\] \{ color-scheme: light; \}/);
  assert.match(light,/html\[data-theme="light"\] input\[type="number"\]::-webkit-inner-spin-button,[\s\S]*?::-webkit-outer-spin-button \{ background-color: transparent; \}/);
  assert.match(light,/input\[type="number"\]:hover::-webkit-outer-spin-button \{ background-color: #e8edef; \}/);
  assert.match(light,/\.field-unit:focus-within input\[type="number"\]::-webkit-outer-spin-button \{ background-color: #f8fafb; \}/);
  assert.match(light,/html\[data-theme="light"\] \.field-unit input:focus-visible \{ outline: 0; \}/);
});

test('Kühlstellen und Ergebnisse reagieren in beiden Designmodi auf Hover', () => {
  const dark=read('src/style.css'),light=read('src/theme.css');
  assert.match(dark,/\.terminal-card:not\(\.edge-card\):hover\{[^}]*background:/);
  assert.match(dark,/\.edge-card:hover\{[^}]*background:/);
  assert.match(dark,/\.edge-card.check:hover\{[^}]*background:/);
  assert.match(dark,/\.edge-card.limit:hover\{[^}]*background:/);
  assert.match(light,/html\[data-theme="light"\] \.terminal-card:hover \{/);
  assert.match(light,/html\[data-theme="light"\] \.edge-card.check:hover/);
  assert.match(dark,/\.result-section:hover,\.endpoint-result:hover\{[^}]*background:/);
  assert.match(dark,/\.result-section.check:hover,\.endpoint-result.check:hover\{[^}]*background:/);
  assert.match(dark,/\.result-section.limit:hover,\.endpoint-result.limit:hover\{[^}]*background:/);
  assert.match(light,/html\[data-theme="light"\] \.result-section.check:hover,/);
  assert.match(light,/html\[data-theme="light"\] \.result-section.limit:hover,/);
});

test('Ergebnis- und Material-Hover gelten in beiden Designmodi einheitlich', () => {
  const dark=read('src/style.css'),light=read('src/theme.css');
  assert.match(dark,/\.result-size-select:hover,\.result-size-select\.liquid:hover\{[^}]*background:#2b3942/);
  assert.match(dark,/\.edge-card select:hover\{[^}]*background:/);
  assert.match(dark,/\.terminal-card \.field-unit:hover\{[^}]*background:/);
  assert.match(light,/html\[data-theme="light"\] \.edge-card select:hover/);
  assert.ok(light.indexOf('.result-size-select.liquid:hover')>light.indexOf('.result-size-select option'));
  assert.ok(light.indexOf('.result-section.check:hover')>light.indexOf('.result-section.check,'));
  assert.match(dark,/\.material-section-heading:hover\{[^}]*background:/);
  assert.match(light,/\.material-section-heading:hover\s*\{[^}]*background:/);
  assert.doesNotMatch(dark,/\.material-row:hover/);
  assert.doesNotMatch(light,/\.material-row:hover/);
});

test('Designschalter sitzt zwischen ZIP Export und Fensterrand mit ausgeglichenen Abständen', () => {
  const style=read('src/style.css'),html=read('index.html');
  assert.match(html,/id="exportProject"[\s\S]*id="themeToggle"/);
  assert.match(style,/\.theme-toggle\{[^}]*margin-left:8px;margin-right:-8px/);
  assert.match(style,/@media\(max-width:1050px\)\{\.theme-toggle\{margin-left:3px;margin-right:-3px\}\}/);
});

test('Designschalter zeigt nur Symbole und folgt im Automatikmodus der Systemeinstellung', () => {
  const html=read('index.html'),app=compactSource('src/app.js');
  const toggle=html.slice(html.indexOf('<button id="themeToggle"'),html.indexOf('</button>',html.indexOf('<button id="themeToggle"'))+9);
  for(const mode of ['auto','light','dark'])assert.match(toggle,new RegExp(`class="theme-icon theme-icon-${mode}"`));
  assert.match(toggle, /theme-icon-auto[^>]*>[\s\S]*?<rect[^>]*>[\s\S]*?<\/svg>/);
  assert.doesNotMatch(toggle, /<span>|aria-pressed|>◐/);
  assert.match(read('src/style.css'),/\.theme-toggle\[data-mode="auto"\] \.theme-icon-auto/);
  assert.match(html, /prefers-color-scheme: light/);
  const source=app.slice(app.indexOf("const THEME_STORAGE="),app.indexOf('  if(window.pdfjsLib)'));
  const button={dataset:{},setAttribute(key,value){this[key]=value},addEventListener:(key,handler)=>listeners[key]=handler},meta={setAttribute(key,value){this[key]=value}},listeners={},stored=[];
  const system={matches:true,addEventListener:(key,handler)=>listeners[key]=handler};
  const document={documentElement:{dataset:{}},querySelector:()=>meta};
  const {mode}=runInNewContext(`(()=>{const $=()=>button;${source};return {mode:()=>themeMode}})()`,{
    window:{matchMedia:()=>system},document,button,localStorage:{getItem:()=>null,setItem:(key,value)=>stored.push(value)}
  });
  assert.equal(mode(),'auto');assert.equal(document.documentElement.dataset.theme,'light');assert.equal(button.dataset.mode,'auto');
  system.matches=false;listeners.change();assert.equal(document.documentElement.dataset.theme,'dark');assert.deepEqual(stored,[]);
  buttonClick();assert.equal(mode(),'light');assert.equal(button.dataset.mode,'light');assert.equal(document.documentElement.dataset.theme,'light');
  listeners.change();assert.equal(document.documentElement.dataset.theme,'light');
  buttonClick();assert.equal(mode(),'dark');assert.equal(button.dataset.mode,'dark');assert.equal(document.documentElement.dataset.theme,'dark');
  system.matches=true;listeners.change();assert.equal(document.documentElement.dataset.theme,'dark');system.matches=false;
  buttonClick();assert.equal(mode(),'auto');assert.equal(button.dataset.mode,'auto');assert.deepEqual(stored,['light','dark','auto']);
  function buttonClick(){listeners.click()}
});

test('Veraltete Ergebnisse werden nicht exportiert und CSV-Namen sind keine Formeln', () => {
  const app=compactSource('src/app.js');
  const nodes=[{id:'plant',name:'Verbund'},{id:'cold',name:' =EVIL()'}],edges=[{id:'edge',from:'plant',to:'cold'}];
  const project={name:'=FORMEL()',nodes,edges,resultStale:false,lastResult:{fluid:'R513A',settings:{},totalCoolingKW:1,rows:[{edgeId:'edge',type:'suction',lengthM:2,sizeId:'22x1',velocityMS:1}],issues:[]}};
  const root={};runInNewContext(read('src/riser-review.js')+read('src/csv-export.js'),{window:root});
  let materials={querySelectorAll:()=>[]};
  const api=root.RohrRunnerCsv.create({getProject:()=>project,catalog:{series:[]},version:()=>'0.0.0',displaySizeLabel:()=>'22 × 1 mm',terminalRouteLength:()=>2,materialsElement:()=>materials,
    resultEdgeOrder:()=>({orderedEdges:edges,edgeNodes:new Map([['edge',{parent:'plant',child:'cold'}]])})});
  const result=api.calculationCsv();assert.match(result,/"'=FORMEL\(\)"/);assert.match(result,/"1";"' =EVIL\(\)";"Verbund";"2,00"/);
  assert.match(result,/"Länge \[m\]"/);assert.match(result,/"Rohrstrecken \(von der Kühlstelle zum Start\)"/);assert.doesNotMatch(result,/"2,00 m"/);assert.match(result,/"Keine Hinweise/);
  nodes[0].name=' =PLANT()';project.lastResult={mode:'secondary',settings:{},fluid:'WATER',secondary:{},rows:[{edgeId:'edge',type:'suction'}]};
  assert.match(api.calculationCsv(),/"'=FORMEL\(\)"/);
  assert.match(api.calculationCsv(),/"1";"' =PLANT\(\)";"' =EVIL\(\)";"Vorlauf"/);
  const materialRow={querySelector:selector=>({b:{textContent:'2 m'},span:{textContent:'+FORMEL()'}}[selector])};
  const section={querySelector:selector=>({'.material-section-heading b':{textContent:'=GRUPPE()'},'.material-unit':{textContent:'m'}}[selector]),querySelectorAll:()=>[materialRow]};
  materials={querySelectorAll:()=>[section]};
  assert.match(api.materialCsv(),/"1";"'=GRUPPE\(\)";"'\+FORMEL\(\)";"2";"m"/);assert.match(api.materialCsv(),/"Summen je Gruppe"[\s\S]*"'=GRUPPE\(\)";"2,0";"m"/);
  project.resultStale=true;assert.equal(api.calculationCsv(),null);assert.equal(api.materialCsv(),null);
  assert.match(app,/,calculation=calculationCsv\(\),materials=materialCsv\(\)/);
  const sync=app.slice(app.indexOf('function syncCsvButtons('),app.indexOf('  const safeName=')).trim(),buttons={exportCsv:{},exportMaterialsCsv:{}};
  const state=candidate=>{runInNewContext(`${sync};syncCsvButtons()`,{project:candidate,$:id=>buttons[id]});return [buttons.exportCsv,buttons.exportMaterialsCsv]};
  for(const button of state({}))assert.ok(button.disabled&&/zuerst das Netz berechnen/.test(button.title));
  for(const button of state({lastResult:{},resultStale:true}))assert.ok(button.disabled&&/veraltet/.test(button.title));
  for(const button of state({lastResult:{},resultStale:false}))assert.ok(!button.disabled&&/exportieren$/.test(button.title));
});

test('Berechnungs-CSV nennt beide Rohre einer doppelten Steigleitung nur bei Bedarf', () => {
  const root={};runInNewContext(read('src/riser-review.js')+read('src/csv-export.js'),{window:root});
  const nodes=[{id:'s',name:'Start'},{id:'t',name:'T-1'},{id:'k',name:'K1'}],edges=[{id:'m',from:'s',to:'t'},{id:'a',from:'t',to:'k'}];
  const table=(rows,settings={})=>{
    const lines=root.RohrRunnerCsv.create({getProject:()=>({name:'Netz',nodes,edges,lastResult:{settings,rows,issues:[],endpoints:[]}}),catalog:{series:[]},version:()=>'',displaySizeLabel:row=>row.sizeId,terminalRouteLength:()=>1,
      materialsElement:()=>null,resultEdgeOrder:()=>({orderedEdges:edges,edgeNodes:new Map()})}).calculationCsv(true),start=lines.findIndex(row=>row[0]==='Nr.');
    return {head:lines[start],rows:lines.slice(start+1,start+3),overview:lines};
  };
  const single={edgeId:'a',type:'suction',sizeId:'28x1.5',lengthM:6,riserLengthM:2,riserSizeId:'22x1',riserVelocityMinMS:8,riserVelocityMaxMS:8.4};
  const double={edgeId:'m',type:'suction',sizeId:'42x1.5',lengthM:14,riserLengthM:4,riserDouble:true,riserSizeId:'22x1',riserLargeSizeId:'35x1.5',riserVelocityMinMS:11.5,riserVelocityMaxMS:15.25,partLoadVelocityMS:8.6};
  const plain=table([single]);assert.ok(!plain.head.includes('Steigleitung zweites Rohr')&&!plain.head.includes('Steigleitung bei Teillast [m/s]'));
  assert.deepEqual([...plain.overview.find(row=>row[0]==='Minimale Teillast')],['Minimale Teillast','kleinste Kühlstelle allein','']);
  const given=table([{...single,partLoadVelocityMS:2.4,partLoadKW:6}],{minPartLoadPercent:30});
  assert.equal(given.rows[0].length,given.head.length);
  assert.equal(given.rows[0][given.head.indexOf('Steigleitung Teillast [kW]')],'6,00');
  assert.equal(given.rows[0][given.head.indexOf('Steigleitung bei Teillast [m/s]')],'2,40','vorgegebene Teillast erscheint auch bei einfachen Steigleitungen');
  assert.deepEqual([...given.overview.find(row=>row[0]==='Minimale Teillast')],['Minimale Teillast','30,0','% der Gesamtleistung']);
  const {head,rows,overview}=table([double,single]),cell=(row,name)=>row[head.indexOf(name)];
  for(const row of rows)assert.equal(row.length,head.length);
  assert.deepEqual(['davon Steigleitung [m]','Steigleitung Rohr','Steigleitung min. Geschwindigkeit [m/s]','Steigleitung max. Geschwindigkeit [m/s]','Steigleitung Ausführung','Steigleitung zweites Rohr','Steigleitung bei Teillast [m/s]'].map(name=>cell(rows[0],name)),['4,00','22x1','11,50','15,25','doppelt','35x1.5','8,60']);
  assert.deepEqual(['Steigleitung Ausführung','Steigleitung zweites Rohr','Steigleitung bei Teillast [m/s]'].map(name=>cell(rows[1],name)),['einfach','','']);
  assert.deepEqual([...overview.find(row=>row[0]==='Trassenlänge gesamt')],['Trassenlänge gesamt','20,0','m'],'die Trasse zählt die Steigleitung einmal');
});

test('Kälteträger-CSV folgt der Ergebnisansicht und nennt Strecken in Fließrichtung', () => {
  const root={};runInNewContext(read('src/riser-review.js')+read('src/csv-export.js'),{window:root});
  const nodes=[{id:'s',name:'Start'},{id:'t',name:'T-1'},{id:'k1',name:'K1'},{id:'k2',name:'K2'}];
  // Der zweite Abzweig ist von der Kühlstelle aus gezeichnet.
  const edges=[{id:'main',from:'s',to:'t'},{id:'a',from:'t',to:'k1'},{id:'b',from:'k2',to:'t'}];
  const rows=edges.flatMap(edge=>['suction','liquid'].map(type=>({edgeId:edge.id,type,lengthM:1})));
  const api=root.RohrRunnerCsv.create({getProject:()=>({name:'Netz',nodes,edges,lastResult:{mode:'secondary',secondary:{},settings:{},rows}}),catalog:{series:[]},version:()=>'',displaySizeLabel:()=>'',terminalRouteLength:()=>1,materialsElement:()=>null,
    resultEdgeOrder:()=>({orderedEdges:[edges[1],edges[2],edges[0]],edgeNodes:new Map([['main',{parent:'s',child:'t'}],['a',{parent:'t',child:'k1'}],['b',{parent:'t',child:'k2'}]])})});
  const lines=api.calculationCsv(true),start=lines.findIndex(row=>row[0]==='Nr.');
  assert.deepEqual([...lines.slice(start+1,start+7)].map(row=>row.slice(0,4).join(' ')),['1 T-1 K1 Vorlauf','2 K1 T-1 Rücklauf','3 T-1 K2 Vorlauf','4 K2 T-1 Rücklauf','5 Start T-1 Vorlauf','6 T-1 Start Rücklauf']);
});

test('CSV stuft Grenzverstöße in beiden Betriebsarten gleich ein', () => {
  const root={};runInNewContext(read('src/riser-review.js')+read('src/csv-export.js'),{window:root});
  const nodes=[{id:'s',name:'Start'},{id:'k',name:'Truhe'}],edges=[{id:'e',from:'s',to:'k'}],row={edgeId:'e',type:'suction',sizeId:'22x1'};
  const csv=lastResult=>root.RohrRunnerCsv.create({getProject:()=>({name:'Netz',nodes,edges,lastResult}),catalog:{series:[]},version:()=>'',displaySizeLabel:()=>'',terminalRouteLength:()=>1,
    materialsElement:()=>null,resultEdgeOrder:()=>({orderedEdges:edges,edgeNodes:new Map()})}).calculationCsv();
  const issue={type:'velocity',severity:'critical',edgeId:'e',lineType:'suction',targetId:'k',message:'zu schnell'};
  const cooling=csv({settings:{},rows:[row],endpoints:[],issues:[issue],notices:[{message:'Teillast prüfen'}],model:{assumptions:['Stationär']}}),
    brine=csv({mode:'secondary',secondary:{},settings:{},rows:[row],endpoints:[],issues:[issue]});
  for(const text of [cooling,brine]){assert.match(text,/"Grenzwert überschritten"/);assert.match(text,/"Kritisch";"zu schnell"/)}
  assert.match(cooling,/"Hinweis";"Teillast prüfen"/);assert.match(cooling,/"Annahmen"\r\n"Stationär"/);
});

test('CSV führt bestätigte Steigleitungen als OK und nennt den geprüften Hinweis', () => {
  const root={};runInNewContext(read('src/riser-review.js')+read('src/csv-export.js'),{window:root});
  const nodes=[{id:'s',name:'Start'},{id:'k',name:'Truhe'}],edges=[{id:'e',from:'s',to:'k'}],row={edgeId:'e',type:'suction',sizeId:'22x1',lengthM:6,riserLengthM:4,riserSizeId:'22x1'};
  const lastResult={valid:false,settings:{},rows:[row],endpoints:[],issues:[{type:'oil-return',severity:'check',edgeId:'e',value:5.9,limit:7,message:'Steigleitung Truhe: 5,9 m/s – Ölrückführung prüfen (unter 7 m/s).'}]};
  const lines=()=>root.RohrRunnerCsv.create({getProject:()=>({name:'Netz',nodes,edges,lastResult}),catalog:{series:[]},version:()=>'',displaySizeLabel:()=>'',terminalRouteLength:()=>1,
    materialsElement:()=>null,resultEdgeOrder:()=>({orderedEdges:edges,edgeNodes:new Map()})}).calculationCsv(true),
    find=name=>[...lines().find(row=>row[0]===name)||[]],state=()=>lines().find(row=>row[0]==='1').at(-1);
  assert.deepEqual([find('Status')[1],state(),find('Prüfen').length,find('davon geprüft und bestätigt').length],['Hinweise prüfen','Prüfen',2,0]);
  edges[0].riserReview=root.RohrRunnerRiserReview.record('e',lastResult);
  assert.deepEqual([find('Status')[1],state(),find('Hinweise')[1],find('davon geprüft und bestätigt')[1]],['Geprüft und bestätigt','OK','1','1']);
  assert.deepEqual(find('Geprüft'),['Geprüft','Steigleitung Truhe: 5,9 m/s (unter 7 m/s).']);
  assert.ok(!lines().some(row=>/Keine Hinweise/.test(row[0])));
});

test('Projekt- und PDF-Import haben Größen- und Komplexitätsgrenzen', async () => {
  const app=compactSource('src/app.js'),source=app.slice(app.indexOf('const MAX_PDF_BYTES='),app.indexOf('  const fromBase64=')).trim();
  const validate=runInNewContext(`(()=>{${source};return validateProjectImport})()`);
  validate({version:1,nodes:[],edges:[],pdfBase64:null});
  assert.throws(()=>validate({version:1,nodes:[],edges:[],pdfBase64:123}),/Eingebettetes PDF/);
  assert.throws(()=>validate({version:1,nodes:Array(3001),edges:[]}),/zu viele Knoten/);
  assert.throws(()=>validate({version:1,nodes:[],edges:Array(5001)}),/zu viele/);
  assert.throws(()=>validate({version:1,nodes:[],edges:[],pdfBase64:'a'.repeat(Math.ceil(25*1024*1024/3)*4+1)}),/Eingebettetes PDF/);
  const pdf=app.slice(app.indexOf('async function importPdfFile('),app.indexOf('  const openPdfFile=')).trim();
  const importPdf=runInNewContext(`(${pdf})`,{MAX_PDF_BYTES:25*1024*1024});
  await assert.rejects(importPdf({size:25*1024*1024+1,arrayBuffer:()=>{throw new Error('PDF wurde geladen')}}),/PDF ist zu groß/);
  assert.match(app,/if\(file\.size>\(packed\?MAX_PACKAGE_BYTES:MAX_PROJECT_BYTES\)\)throw Error/);
  assert.match(app,/if\(bytes\.byteLength>MAX_PDF_BYTES\)throw new Error/);
  const load=app.slice(app.indexOf('async function preparePdfDocument('),app.indexOf("  $('openPdf')")).trim();
  const old={destroy:()=>{}},next={getPage:async()=>({getViewport:()=>({width:12000,height:800})}),destroy(){this.destroyed=true}};
  const ctx={MAX_PDF_BYTES:25*1024*1024,setTimeout,clearTimeout,window:{pdfjsLib:{}},location:{protocol:'https:'},PdfDecoderFactory:class{},pdfjsLib:{getDocument:()=>({promise:Promise.resolve(next),destroy:()=>{next.destroyed=true}})},pdf:old,pdfBytes:new ArrayBuffer(1),pdfName:'alt.pdf'};
  const loadPdf=runInNewContext(`(()=>{${load};return loadPdfBytes})()`,ctx);
  await assert.rejects(loadPdf(new ArrayBuffer(10)),/PDF-Seite überschreitet/);
  assert.equal(ctx.pdf,old);assert.equal(ctx.pdfName,'alt.pdf');assert.equal(next.destroyed,true);
});

const switchHarness=(app,overrides={})=>{
  const stop=app.slice(app.indexOf('function abortWorkerJobs('),app.indexOf('  function startEmpty(')).trim();
  const open=app.slice(app.indexOf('function storedResultUsable('),app.indexOf('  async function restoreProjects(')).trim();
  const block=()=>({innerHTML:'',dataset:{},classList:{add(){},toggle(){}},replaceChildren(){}});
  const nodes={calculate:{disabled:true,innerHTML:''},projectName:{value:'Alt'},pageLabel:{textContent:''},emptyState:block(),
    results:block(),materials:block(),issues:block(),resultNotices:block(),calculationError:block(),exportCsv:block(),exportMaterialsCsv:block()};
  const ctx={clearInterval:()=>{},clearTimeout:()=>{},cancelAnimationFrame:()=>{},scheduleSave:{timer:0},pending:new Map([[3,{}]]),$:id=>nodes[id],
    store:{get:async id=>id==='new'?{id:'new',settings:{},nodes:[],edges:[],revision:4}:null},revisions:new Map(),channel:null,windowId:'w',hideOverview(){},focusStage(){},assignment:null,syncAssignment(){},conflictId:null,clearConflict(){},syncAccess(){},stopSaveTimers(){},setSaveState(){},holders:new Map(),attempts:new Map(),placedPlans:new Set(),folder:{path:''},uid:()=>'pdf-1',currentPdfState:()=>({}),persistProject:async()=>{},
    canvas:{},zoomFrame:0,migrateTerminalRisers:()=>{},defaults:{},document:{querySelector:()=>null},renderAll:()=>{},updateScale:()=>{},fitSurface:()=>{},
    settingsFromUI:()=>({}),showResult:()=>{},clearResultsView:()=>{nodes.results.dataset.hasResult='';nodes.results.innerHTML='Berechnung starten'},
    invalidate:()=>{},syncCsvButtons:()=>{},localStorage:{setItem:()=>{}},notifyError:message=>{ctx.error=message},updateHistoryButtons:()=>{},setProjectName:name=>{nodes.projectName.value=name},applySettingsToUI:()=>{},releasePdfStates:()=>{},...overrides};
  const api=runInNewContext(`(()=>{let project={id:'old',nodes:[1],edges:[]},runId=3,calculationStatusTimer=1,history=['old'],future=['old'],selection={id:'old'},multiSelection=new Set(),projectHasBeenSaved=true,worker=null,pdfRenderTask=null,pdf=ctxPdf,pdfPage=null,pdfBytes=null,renderViewport=null,pdfName='alt.pdf',pdfKey=null,pdfId=0,pdfStates=new Map(),zoom=2,zoomTarget=2,pan={x:5,y:5},panTarget={x:5,y:5};${stop};${open};return {activateProject,switchProject,state:()=>({project,runId,history,future,selection,pdf,pdfName,zoomTarget})}})()`,{...ctx,ctxPdf:overrides.ctxPdf||null});
  return {api,ctx,nodes};
};

test('Projektwechsel verwirft laufende Berechnungen und Undo aus anderen Projekten', async () => {
  const app=compactSource('src/app.js'),{api,ctx,nodes}=switchHarness(app);
  await api.activateProject('new');
  const state=api.state();assert.equal(state.project.id,'new',ctx.error);assert.equal(state.runId,4);
  assert.equal(state.history.length,0);assert.equal(state.future.length,0);assert.equal(state.selection,null);
  assert.equal(ctx.pending.size,0);assert.equal(nodes.calculate.disabled,false);
  assert.equal(nodes.results.dataset.hasResult,'');assert.match(nodes.results.innerHTML,/Berechnung starten/);
  assert.match(app,/data=await readProjectFile\(file\)\}catch\(err\)\{notifyError\('Projekt konnte nicht geöffnet werden: /);
  assert.match(app,/await switchProject\(next,\{assigned:[^{}]*,saved:replace,bytes:data\.pdfBase64/);
});

test('Später Fehler beim Projektwechsel stellt das vorherige Projekt vollständig wieder her', async () => {
  const app=compactSource('src/app.js'),oldPdf={destroy(){this.destroyed=true}};
  const {api,ctx}=switchHarness(app,{ctxPdf:oldPdf,renderAll:()=>{if(api.state().project.id==='new')throw new Error('Renderfehler')}});
  await api.activateProject('new');
  const state=api.state();
  assert.equal(state.project.id,'old');assert.deepEqual([...state.history],['old']);assert.deepEqual([...state.future],['old']);
  assert.equal(state.selection.id,'old');assert.equal(state.pdf,oldPdf);assert.equal(state.pdfName,'alt.pdf');assert.equal(state.zoomTarget,2);
  assert.equal(oldPdf.destroyed,undefined);assert.match(ctx.error,/bisherige Projekt bleibt geöffnet.*Renderfehler/);
  const failedPdf={destroy(){this.destroyed=true}},rejected=switchHarness(app,{ctxPdf:oldPdf,preparePdfDocument:async()=>({pdf:failedPdf,bytes:new ArrayBuffer(1)}),renderAll:()=>{if(rejected.api.state().project.id==='x')throw new Error('spät')}});
  await assert.rejects(rejected.api.switchProject({id:'x',nodes:[],edges:[]},{bytes:new ArrayBuffer(1)}),/spät/);
  assert.equal(rejected.api.state().project.id,'old');assert.equal(failedPdf.destroyed,true);assert.equal(oldPdf.destroyed,undefined);
});

test('Ungültiges PDF bricht den Projektwechsel vor jeder Zustandsänderung ab', async () => {
  const app=compactSource('src/app.js'),{api}=switchHarness(app,{preparePdfDocument:async()=>{throw new Error('PDF defekt')}});
  await assert.rejects(api.switchProject({id:'x',nodes:[],edges:[]},{bytes:new ArrayBuffer(1)}),/PDF defekt/);
  const state=api.state();assert.equal(state.project.id,'old');assert.equal(state.runId,3);assert.equal(state.history.length,1);
});

test('Speichervorgänge laufen nacheinander und vermischen keine Projekte', async () => {
  const app=compactSource('src/app.js'),source=app.slice(app.indexOf('  const attempts=new Map()'),app.indexOf('  async function requestPersistentStorage(')).trim();
  const writes=[],releases=[],conflicts=[];
  const ctx={$:()=>({value:''}),settingsFromUI:()=>({}),clone:value=>JSON.parse(JSON.stringify(value)),nothingToSave:()=>false,setSaveState(){},
    projectPdfBytes:async()=>null,requestPersistentStorage(){},channel:null,readOnly:()=>false,folder:{path:''},crypto:{randomUUID:()=>'v'},revisions:new Map([['A',7]]),showConflict:()=>conflicts.push('A'),
    store:{hasPdf:async()=>false,save:(value,{revision,changedBy})=>new Promise((resolve,reject)=>{assert.equal(changedBy.name,'Test Person');writes.push(`${value.id}:start:${revision}`);releases.push(error=>{writes.push(value.id+':end');error?reject(error):resolve(8)})})},
    currentPerson:()=>({id:'b',name:'Test Person',kuerzel:'TP'}),Uint8Array,refreshOverview(){},Promise};
  const api=runInNewContext(`(()=>{let project={id:'A',nodes:[1]},pdfName='',pdfKey=null,pdfBytes=null,lockedId=null,projectHasBeenSaved=true,conflictId=null,saveQueue=Promise.resolve();${source};return {persistProject,set:p=>{project=p}}})()`,ctx);
  const wait=()=>new Promise(resolve=>setTimeout(resolve,5));
  const first=api.persistProject();api.set({id:'B',nodes:[2]});const second=api.persistProject();
  await wait();assert.deepEqual(writes,['A:start:7'],'zweiter Schreibvorgang startet vor Ende des ersten');
  releases[0]();await first;await wait();releases[1]();await second;
  assert.deepEqual(writes,['A:start:7','A:end','B:start:undefined','B:end']);assert.equal(ctx.revisions.get('A'),8);
  // Ein fremder Speicherstand wird gemeldet und nicht überschrieben.
  api.set({id:'A',nodes:[1]});const third=api.persistProject();await wait();
  releases[2](Object.assign(new Error('fremd'),{name:'ConflictError'}));
  assert.equal(await third,false);assert.deepEqual(conflicts,['A']);
});

test('Abgebrochene Berechnung beendet den beschäftigten Worker', () => {
  const app=compactSource('src/app.js'),source=app.slice(app.indexOf('  function abortWorkerJobs('),app.indexOf('  function stopPreviousCalculation(')).trim();
  const busy={terminate(){this.terminated=true}},idle={terminate(){this.terminated=true}};
  const run=(current,pending)=>runInNewContext(`(()=>{let worker=current;${source};abortWorkerJobs();return worker})()`,{current,pending});
  assert.equal(run(busy,new Map([[1,{}]])),null);assert.equal(busy.terminated,true);
  assert.equal(run(idle,new Map()),idle);assert.equal(idle.terminated,undefined);
  assert.match(app,/if\(!workerUrl\)\{await workerSourceLoading;/);
});

test('Lokaler Server liefert nur öffentliche Anwendungsdateien aus', async t => {
  const reservation=createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));
  const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:new URL('../',import.meta.url),env:{...process.env,ROHRRUNNER_PORT:String(port)},stdio:['ignore','pipe','pipe']});
  t.after(()=>server.kill());
  let timeout;try{await Promise.race([new Promise((resolve,reject)=>{server.stdout.once('data',resolve);server.once('exit',()=>reject(new Error('Server konnte nicht starten')))}),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Serverstart dauert zu lange')),3000)})])}finally{clearTimeout(timeout)}
  const get=async path=>(await fetch(`http://127.0.0.1:${port}${path}`)).status;
  assert.equal(await get('/'),200);assert.equal(await get('/src/app.js'),200);
  assert.equal(await get('/.git/config'),403);assert.equal(await get('/package.json'),403);
  assert.equal(await get('/node_modules/.package-lock.json'),403);
  assert.equal(await get('/src%2f..%2f.git%2fconfig'),403);
});

test('Starter erkennt laufende Server und belegte Ports', async t => {
  const freePort=async()=>{const probe=createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const {port}=probe.address();await new Promise(resolve=>probe.close(resolve));return port};
  const launch=port=>{const child=spawn(process.execPath,['scripts/start.mjs'],{cwd:root,env:{...process.env,ROHRRUNNER_PORT:String(port),ROHRRUNNER_NO_BROWSER:'1'}});let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{output+=chunk});
    t.after(()=>child.kill());return {child,text:async pattern=>{for(let i=0;i<60&&!pattern.test(output);i++)await new Promise(resolve=>setTimeout(resolve,50));return output},code:new Promise(resolve=>child.once('exit',resolve))}};
  const port=await freePort(),first=launch(port);
  assert.match(await first.text(/Strg\+C/),/Zum Beenden Strg\+C/);
  const response=await fetch(`http://127.0.0.1:${port}/`);
  assert.match(response.headers.get('content-security-policy'),/default-src 'self'.*object-src 'none'/);
  const second=launch(port);assert.equal(await second.code,0);assert.match(await second.text(/läuft/),/läuft bereits/);
  const foreign=createServer(socket=>socket.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok'));await new Promise(resolve=>foreign.listen(0,'127.0.0.1',resolve));t.after(()=>foreign.close());
  const third=launch(foreign.address().port);assert.equal(await third.code,1);assert.match(await third.text(/belegt/),/anderes Programm belegt/);
});

test('Webversion enthält Richtlinie und keine ungenutzten Großdateien', async () => {
  const {policy}=await import('../scripts/csp.mjs'),html=read('index.html'),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const {createHash}=await import('node:crypto');
  assert.ok(policy.includes(`'sha256-${createHash('sha256').update(script).digest('base64')}'`),'Inline-Skript ist über seinen Hash erlaubt');
  assert.doesNotMatch(policy,/script-src[^;]*unsafe-inline/);
  const workflow=read('.github/workflows/pages.yml');
  assert.match(workflow,/build:\n    needs: test/);
  for(const command of ['format:check','test:all','review-audit.mjs','test:browser'])assert.ok(workflow.includes(command),command);
});

test('Update-Prüfung lässt sich dauerhaft abschalten', () => {
  const calls=[],stored={'rohrrunner.updateCheck.v1':'0'},toggle={},notice={querySelector:()=>({})};
  runInNewContext(read('src/update-check.js'),{document:{querySelector:()=>({textContent:'Version 1.0.0'}),getElementById:id=>id==='updateCheck'?toggle:notice},
    localStorage:{getItem:key=>stored[key]??null,setItem:(key,value)=>{stored[key]=value}},fetch:async url=>{calls.push(url);return {ok:false}},AbortController,setTimeout,clearTimeout,window:{},navigator:{},console});
  assert.equal(calls.length,0);assert.equal(toggle.checked,false);
  toggle.checked=true;toggle.onchange();assert.equal(calls.length,1);assert.equal(stored['rohrrunner.updateCheck.v1'],'1');
});

const riserReview=()=>{const window={};runInNewContext(read('src/riser-review.js'),{window});return window.RohrRunnerRiserReview};

test('Steigleitungsliste enthält jede berechnete Saugleitung mit Steigleitung, auch ohne Warnung', () => {
  const app=compactSource('src/app.js'),source=app.slice(app.indexOf('function riserInResult('),app.indexOf('  function riserSuccess(')).trim();
  const visible=runInNewContext(`(${source})`,{riserLengthFor:edge=>edge.pipeRiser?edge.pipeRiserLengthM:0});
  const edge={id:'e',pipeRiser:true,pipeRiserLengthM:2},result={rows:[{edgeId:'e',type:'suction'}],issues:[]};
  assert.equal(visible(edge,result),true);
  assert.equal(visible(edge,{rows:[{edgeId:'other',type:'suction'},{edgeId:'e',type:'liquid'}],issues:[]}),false);
  assert.equal(visible(edge,null),false);
  edge.pipeRiserLengthM=0;assert.equal(visible(edge,result),false);
  edge.pipeRiserLengthM=2;edge.pipeRiser=false;assert.equal(visible(edge,result),false);
});

test('Steigleitung ist ohne gesonderte Prüfung grün, wenn das aktuelle Ergebnis die Mindestgeschwindigkeit einhält', () => {
  const app=compactSource('src/app.js'),source=app.slice(app.indexOf('function riserSuccess('),app.indexOf('  const riserLabel=')).trim();
  const project={resultStale:false},RiserReview=riserReview(),success=runInNewContext(`(${source})`,{project,RiserReview,RISER_ISSUES:RiserReview.ISSUES,riserLengthFor:edge=>edge.pipeRiser?edge.pipeRiserLengthM:0});
  const edge={id:'e',pipeRiser:true,pipeRiserLengthM:2,riserSizeId:'18x1'};
  const result={rows:[{edgeId:'e',type:'suction',riserSizeId:'18x1',riserLengthM:2}],issues:[]};
  assert.equal(success(edge,result),true);
  for(const type of ['oil-return','riser-velocity']){result.issues=[{type,edgeId:'e'}];assert.equal(success(edge,result),false,type)}
  result.issues=[{type:'velocity',edgeId:'e'}];assert.equal(success(edge,result),true,'das Rohr der Strecke wird getrennt bewertet');
  // Geprüft und bestätigt gilt als OK, bei veraltetem Ergebnis aber nicht.
  result.issues=[{type:'oil-return',edgeId:'e',severity:'check',value:5.9,limit:7}];edge.riserReview=RiserReview.record('e',result);
  assert.equal(success(edge,result),true,'bestätigt');project.resultStale=true;assert.equal(success(edge,result),false);project.resultStale=false;
  result.issues[0].value=5;assert.equal(success(edge,result),false,'schlechter als bestätigt');delete edge.riserReview;
  result.issues=[];project.resultStale=true;assert.equal(success(edge,result),false);
  project.resultStale=false;edge.pipeRiserLengthM=3;assert.equal(success(edge,result),false);
  edge.pipeRiserLengthM=2;edge.riserSizeId='15x1';assert.equal(success(edge,result),false,'andere Größe als berechnet');
  delete edge.riserSizeId;assert.equal(success(edge,result),true,'automatische Größe');
  assert.equal(success(edge,null),false);assert.equal(success(edge,{rows:[],issues:[]}),false);
  Object.assign(edge,{pipeRiserDouble:true,riserSizeId:'18x1',riserSmallSizeId:'15x1',riserLargeSizeId:'22x1'});
  assert.equal(success(edge,result),false,'als einfache Steigleitung berechnet');
  result.rows=[{edgeId:'e',type:'suction',riserDouble:true,riserSizeId:'15x1',riserLargeSizeId:'22x1',riserLengthM:2}];assert.equal(success(edge,result),true);
  edge.riserLargeSizeId='28x1.5';assert.equal(success(edge,result),false,'andere große Leitung');
  delete edge.pipeRiserDouble;assert.equal(success(edge,result),false,'als doppelte Steigleitung berechnet');
  assert.match(app,/riserLabel=ok=>\(?ok\?'Steigleitung OK':'Steigleitung prüfen'/);
  assert.match(app,/syncRiserList\(\);drawNetwork\(\);scheduleSave\(\)/);
});

test('Rohrstrecken zeigen Gesamtlänge und nur die Geschwindigkeiten ihres eigenen Rohrs', () => {
  const app=compactSource('src/app.js');
  const result=app.slice(app.indexOf('function showResult('),app.indexOf("resultGroup('pipe-results'",app.indexOf('function showResult(')));
  assert.match(result,/titleRow\.append\(title,resultLength\(sl\?\.lengthM\?\?fl\?\.lengthM\)\)/);
  assert.match(result,/resultLine\('SL',selectFor\('suction',sl\),\['ΔT',format\(sl\?\.temperatureDropK,2\),'K',dropState\('suction'\)\],\[format\(sl\?\.velocityMS,1\),'m\/s',velocityState\]\)/);
  assert.match(result,/resultLine\('FL',selectFor\('liquid',fl\),\['ΔT',format\(fl\?\.temperatureDropK,2\),'K',dropState\('liquid'\)\],\[format\(fl\?\.velocityMS,1\),'m\/s',''\]\)/);
  assert.doesNotMatch(result,/riserVelocityMinMS|\+ ↑/);
  assert.match(result,/resultStatusByEdge\(\{\.\.\.result,issues:pipeIssues\}\)/,'Steigleitungen färben die Rohrstrecke nicht');
});

test('Steigleitung bleibt in Berechnung, CSV und Materialmengen als zusätzliche Sauglänge erhalten', () => {
  const app=compactSource('src/app.js')+compactSource('src/csv-export.js');
  assert.match(app, /riserLengthFor\(edge\)/);
  assert.match(app, /edge\.pipeRiser\?Math\.max\(0,Number\(edge\.pipeRiserLengthM\)\|\|0\):0/);
  const source=app.slice(app.indexOf('function splitRiserMaterialRows('),app.indexOf('  function renderMaterialList(')).trim();
  const split=runInNewContext(`(${source})`);
  const rows=split([{type:'suction',lengthM:9,riserLengthM:2,sizeId:'22x1',riserSizeId:'22x1'},
    {type:'suction',lengthM:6,riserLengthM:1,sizeId:'22x1',riserSizeId:'18x1'},
    {type:'liquid',lengthM:9,riserLengthM:0,sizeId:'12x1'}]);
  assert.deepEqual(rows.map(row=>[row.lengthM,row.sizeId,row.riser]),[[7,'22x1',false],[2,'22x1',true],[5,'22x1',false],[1,'18x1',true],[9,'12x1',false]]);
  const double=split([{type:'suction',lengthM:9,riserLengthM:2,sizeId:'42x1.5',riserDouble:true,riserSizeId:'22x1',riserLargeSizeId:'35x1.5'}]);
  assert.deepEqual(double.map(row=>[row.lengthM,row.sizeId,row.riser]),[[7,'42x1.5',false],[2,'22x1',true],[2,'35x1.5',true]],'beide Leitungen zählen mit voller Länge');
  assert.match(app, /\[true,'Steigleitung · Saugleitung'\]/);
  assert.match(app, /row\.riser===riser/);
  assert.match(app, /'davon Steigleitung \[m\]'/);
  assert.match(app, /'Steigleitung Rohr','Steigleitung min\. Geschwindigkeit \[m\/s\]'/);
  assert.match(app, /data-edge-riser="enabled"/);
  assert.match(app, /data-edge-riser="length"/);
  assert.match(app, /class="terminal-riser edge-riser"/);
  assert.match(app, /class="terminal-riser-length edge-riser-length"/);
  assert.match(app, /riserLength\.closest\('label'\)\.classList\.toggle\('disabled',!enabled\.checked\)/);
  assert.match(app, /riserLength\.disabled=!enabled\.checked/);
  assert.match(read('src/style.css'), /\.edge-card-grid \.terminal-riser/);
  assert.match(app, /function migrateTerminalRisers\(/);
});

test('Gesamtlänge summiert Planstrecke, zusätzliche Rohrlänge und vertikale Steigleitung einmal', () => {
  const app=compactSource('src/app.js'),source=app.slice(app.indexOf('function terminalRouteLength('),app.indexOf('  function updateLengthDisplays(')).trim();
  const node={id:'cold',type:'endpoint'};
  const project={calibration:1,nodes:[{id:'plant',type:'start'},node],edges:[{from:'plant',to:'cold',extraLengthM:1,pipeRiser:true,pipeRiserLengthM:3,points:[{x:0,y:0},{x:4,y:0}]}]};
  const riser=app.slice(app.indexOf('function shownRiserLength('),app.indexOf('  function riserInResult(')).trim(),currentSettings={mode:'refrigerant'};
  const length=runInNewContext(`(()=>{${riser};return ${source}})()`,{project,currentSettings,edgePoints:edge=>edge.points});
  assert.equal(length(node),8);
  currentSettings.mode='secondary';assert.equal(length(node),5,'Kälteträgerkreis zeigt keine Steigleitung');
  currentSettings.mode='refrigerant';
  project.edges[0].extraLengthM=2;
  assert.equal(length(node),9);
  project.edges[0].pipeRiser=false;
  assert.equal(length(node),6);
});

test('Zusätzliche Längen aktualisieren beide Längenanzeigen bei Eingabe, übrige Werte erst bei Bestätigung', () => {
  const app=compactSource('src/app.js');
  const route=app.slice(app.indexOf('function terminalRouteLength('),app.indexOf('  function updateLengthDisplays(')).trim();
  const update=app.slice(app.indexOf('function updateLengthDisplays('),app.indexOf('  function renderTerminals(')).trim();
  const riser=app.slice(app.indexOf('function shownRiserLength('),app.indexOf('  function syncResultSelection(')).trim();
  const node={id:'cold',type:'endpoint'};
  const edge={id:'pipe',from:'plant',to:'cold',extraLengthM:3,pipeRiser:true,pipeRiserLengthM:5,points:[{x:0,y:0},{x:4,y:0}]};
  const project={calibration:1,nodes:[{id:'plant',type:'start'},node],edges:[edge]};
  const terminalLabel={textContent:''},edgeLabel={textContent:''};
  const terminalRow={dataset:{terminalId:'cold'},querySelector:()=>terminalLabel},edgeCard={dataset:{edgeCard:'pipe'},querySelector:()=>edgeLabel};
  const document={querySelectorAll:selector=>selector.startsWith('.terminal-card')?[terminalRow]:[edgeCard]};
  const context={project,document,currentSettings:{mode:'refrigerant'},edgePoints:item=>item.points,format:(value)=>value.toFixed(1)};
  const refresh=runInNewContext(`(()=>{${route};${riser};return ${update}})()`,context);
  refresh();assert.equal(terminalLabel.textContent,'12.0 m');assert.equal(edgeLabel.textContent,'12.0 m');
  edge.extraLengthM=4;refresh();assert.equal(terminalLabel.textContent,'13.0 m');assert.equal(edgeLabel.textContent,'13.0 m');
  edge.pipeRiserLengthM=7;refresh();assert.equal(terminalLabel.textContent,'15.0 m');assert.equal(edgeLabel.textContent,'15.0 m');
  assert.match(app, /if\(key==='extraLengthM'\)\{field.onfocus=.*field.oninput=\(\)=>\{/);
  assert.doesNotMatch(app, /name.oninput=|value.oninput=|riserLength.oninput=|riserLengthInput.oninput=/);
  assert.match(app, /data-edge-riser="enabled"[^>]*><span>ja<\/span>/);
});

test('alte Kühlstellenlängen wandern einmalig auf die angeschlossene Rohrstrecke', () => {
  const app=compactSource('src/app.js');
  const migration=app.slice(app.indexOf('function migrateTerminalRisers('),app.indexOf('  function migrateStartName(')).trim();
  const calculation=app.slice(app.indexOf('function projectForCalculation('),app.indexOf('  function resultStatusByEdge(')).trim();
  const project={nodes:[{id:'plant',type:'start'},{id:'cold',type:'endpoint',extraLengthM:2,suctionRiser:true,riserLengthM:3}],edges:[{id:'pipe',from:'plant',to:'cold',extraLengthM:1,pipeRiser:true,pipeRiserLengthM:4,riserSizeId:'18x1',suctionRiser:true,riserLengthM:3}]};
  const context={project,clone:value=>JSON.parse(JSON.stringify(value))};
  const migrate=runInNewContext(`(${migration})`,context),forCalculation=runInNewContext(`(${calculation})`,context);
  migrate();
  assert.equal(project.edges[0].extraLengthM,3);
  assert.equal(project.edges[0].pipeRiserLengthM,7);
  assert.equal(project.edges[0].riserSizeId,'18x1');
  assert.equal(project.nodes[1].extraLengthM,undefined);
  assert.equal(project.nodes[1].riserLengthM,undefined);
  assert.equal(project.nodes[1].suctionRiser,undefined);
  migrate();
  assert.equal(project.edges[0].extraLengthM,3);
  assert.equal(project.edges[0].pipeRiserLengthM,7);
  assert.equal(forCalculation().edges[0].riserLengthM,7);
  assert.equal(forCalculation().edges[0].doubleRiser,false);
  Object.assign(project.edges[0],{pipeRiserDouble:true,riserSmallSizeId:'15x1',riserLargeSizeId:'22x1'});
  const double=forCalculation().edges[0];
  assert.deepEqual([double.doubleRiser,double.riserSizeId,double.riserSmallSizeId,double.riserLargeSizeId],[true,undefined,'15x1','22x1']);
  assert.equal(project.edges[0].riserSizeId,'18x1','die Größe der einfachen Ausführung bleibt gespeichert');
  project.edges[0].pipeRiser=false;
  const disabled=forCalculation().edges[0];
  assert.equal(disabled.suctionRiser,false);
  assert.equal(disabled.riserSizeId,undefined);
  assert.match(app, /function renderAll\(\)\{migrateStartName\(\);migrateTerminalRisers\(\)/);
  const pending={nodes:[{id:'cold',type:'endpoint',extraLengthM:2,suctionRiser:true,riserLengthM:3}],edges:[]};
  const migratePending=runInNewContext(`(${migration})`,{project:pending});
  migratePending();
  assert.equal(pending.nodes[0].extraLengthM,2);
  pending.nodes.push({id:'plant',type:'start'});
  pending.edges.push({id:'pipe',from:'cold',to:'plant'});
  migratePending();
  assert.equal(pending.edges[0].extraLengthM,2);
  assert.equal(pending.edges[0].pipeRiserLengthM,3);
});

test('ältere Steigleitung an gemeinsamer Rohrstrecke wird ohne Verdopplung überführt', () => {
  const app=compactSource('src/app.js');
  const migration=app.slice(app.indexOf('function migrateTerminalRisers('),app.indexOf('  function migrateStartName(')).trim();
  const calculation=app.slice(app.indexOf('function projectForCalculation('),app.indexOf('  function resultStatusByEdge(')).trim();
  const project={nodes:[{id:'start',type:'start'},{id:'branch',type:'junction'}],edges:[{id:'main',from:'start',to:'branch',suctionRiser:true,riserLengthM:5,riserSizeId:'18x1'}]};
  const context={project,clone:value=>JSON.parse(JSON.stringify(value))};
  runInNewContext(`(${migration})`,context)();
  const edge=runInNewContext(`(${calculation})`,context)().edges[0];
  assert.equal(project.edges[0].pipeRiserLengthM,5);
  assert.equal(edge.riserLengthM,5);
  assert.equal(edge.riserSizeId,'18x1');
});

test('Ältere Startknoten mit Standardname Verbund werden für Plan und Listen zu Start', () => {
  const app=compactSource('src/app.js'),html=read('index.html');
  const source=app.slice(app.indexOf('function migrateStartName('),app.indexOf('  function renderAll(')).trim();
  const project={nodes:[{type:'start',name:'Verbund'},{type:'start',name:'Eigener Name'},{type:'endpoint',name:'Verbund'}]};
  runInNewContext(`(${source})`,{project})();
  assert.deepEqual(project.nodes.map(node=>node.name),['Start','Eigener Name','Verbund']);
  assert.match(app,/function renderAll\(\)\{migrateStartName\(\)/);
  assert.match(html,/data-tool="start" title="Start setzen \(A\)" aria-pressed="false"><span aria-hidden="true"><svg class="icon" aria-hidden="true"><use href="#i-start"\/><\/svg><\/span><small>Start<\/small>/);
  assert.doesNotMatch(read('README.md'),/\bVerbund\b/);
});

test('Rohrstrecken in Vorgaben und Ergebnissen folgen Kühlstellen zum Start', () => {
  const app=compactSource('src/app.js'),source=app.slice(app.indexOf('function resultEdgeOrder('),app.indexOf('  function projectForCalculation(')).trim();
  const project={nodes:[{id:'start',type:'start',name:'Start'},{id:'tee',type:'junction',name:'T1'},{id:'cold-a',type:'endpoint',name:'Kühlstelle A'},{id:'cold-b',type:'endpoint',name:'Kühlstelle B'}],edges:[{id:'main',from:'start',to:'tee'},{id:'b',from:'tee',to:'cold-b'},{id:'a',from:'cold-a',to:'tee'}]};
  const ordered=runInNewContext(`(${source})`,{project})();
  assert.deepEqual(Array.from(ordered.orderedEdges,edge=>edge.id),['b','a','main']);
  assert.equal(ordered.edgeNodes.get('a').child,'cold-a');
  assert.equal(ordered.edgeNodes.get('main').parent,'start');
  assert.match(app, /const nodes=new Map\(project.nodes.map\(node=>\[node.id,node\]\)\),\{orderedEdges,edgeNodes\}=resultEdgeOrder\(\)/);
  assert.match(app, /for\(const edge of orderedEdges\)\{\s*const relation=edgeNodes.get\(edge.id\),child=relation\?\.child/);
  assert.match(app, /from=target,to=source/);
  project.edges.push({id:'draft',from:'start',to:'missing'});
  assert.equal(runInNewContext(`(${source})`,{project})().orderedEdges.at(-1).id,'draft');
  const draft={nodes:[{id:'start',type:'start'},{id:'cold',type:'endpoint'},{id:'tee',type:'junction'}],edges:[{id:'plant',from:'start',to:'tee'},{id:'terminal',from:'tee',to:'cold'}]};
  assert.deepEqual(Array.from(runInNewContext(`(${source})`,{project:draft})().orderedEdges,edge=>edge.id),['terminal','plant']);
  draft.nodes=draft.nodes.filter(node=>node.id!=='start');
  assert.deepEqual(Array.from(runInNewContext(`(${source})`,{project:draft})().orderedEdges,edge=>edge.id),['terminal','plant']);
});

test('Kühlstellen enthalten nur Name, Leistung und Gesamtlänge in einer Zeile', () => {
  const app=compactSource('src/app.js'),style=read('src/style.css');
  const terminals=app.slice(app.indexOf('function renderTerminals('),app.indexOf('  function renderEdges('));
  assert.match(terminals, /nameTitle\.textContent='Name';nameField\.append\(nameTitle,name\);row\.append\(nameField,load,lengthBox\)/);
  assert.match(terminals, /title\.textContent=caption;label\.append\(title\)/);
  assert.match(style, /\.terminal-name input\{[^}]*height:25px/);
  assert.match(style, /\.terminal-card:not\(\.edge-card\)>\.terminal-name,\.terminal-card:not\(\.edge-card\)>\.terminal-load,\.terminal-card:not\(\.edge-card\)>\.terminal-card-length\{display:grid;grid-template-rows:11px 25px;gap:0/);
  assert.match(style, /\.terminal-card:not\(\.edge-card\)>\.terminal-card-length strong\{height:25px/);
  assert.doesNotMatch(terminals, /extraLengthM|suctionRiser|riserLengthM|terminal-delete/);
  assert.match(style, /\.terminal-card:not\(\.edge-card\)\{display:grid;grid-template-columns:/);
  assert.match(style, /\.edge-card-grid\{[^}]*minmax\(90px,1fr\)/);
  assert.ok(app.includes("$('deleteSelection').onclick=onDelete"));
});

test('Gleichzeitigkeit steht am Ende der Auslegungskriterien', () => {
  const html=read('index.html'),criteria=html.slice(html.indexOf('<h2>Auslegungskriterien</h2>'),html.indexOf('<details class="advanced-settings">'));
  assert.equal((criteria.match(/data-setting="simultaneity"/g)||[]).length,1);
  assert.match(criteria, /data-setting="secondaryPressureLimitKPa"[\s\S]*data-setting="simultaneity"/);
  assert.doesNotMatch(criteria.slice(criteria.indexOf('data-setting="simultaneity"')+13), /data-setting=/);
});

test('Steigleitungsdialog zeigt je Leitung die passenden Geschwindigkeiten und den Status', () => {
  const app=compactSource('src/app.js'),html=read('index.html');
  const values=app.slice(app.indexOf('function riserReadings('),app.indexOf('  const narrowRiser=')).trim(),preview=app.slice(app.indexOf('function riserSummary('),app.indexOf('  function openRiserDialog(')).trim();
  const current={textContent:''},drawn=[],format=(v,d)=>Number.isFinite(v)?v.toFixed(d):'—';
  const {riserReadings:readings,renderRiserPreview:render}=runInNewContext(`(()=>{${values}${preview};return {riserReadings,renderRiserPreview}})()`,{$:()=>current,RISER_ISSUES:['oil-return','riser-velocity'],displaySizeLabel:()=>'22 × 1 mm',format,drawRiserFigure:(...args)=>drawn.push(args)});
  const plain=value=>JSON.parse(JSON.stringify(value)),settings={minVelocityMS:7,maxVelocityMS:30,simultaneity:1};
  const row={edgeId:'e',type:'suction',lengthM:9,riserLengthM:3,riserVelocityMinMS:8.4,temperatureDropK:0.42};
  const double={edgeId:'d',type:'suction',lengthM:9,riserLengthM:3,riserDouble:true,riserVelocityMinMS:6.2,riserSmallVelocityMS:6.2,riserLargeVelocityMS:15.6,partLoadVelocityMS:8.6,partLoadKW:5,partLoadSmallOnly:true};
  // Einfache Steigleitung: ohne Teillast, als Hinweis und als vorgegebenes Kriterium
  assert.deepEqual(plain(readings(row,settings)),{single:[['Volllast',8.4,'ok'],['Teillast','immer 100 %','off']]});
  const part={...row,partLoadVelocityMS:2.4,partLoadKW:5};
  assert.deepEqual(plain(readings(part,settings)).single[1],['Teillast 5.0\u00a0kW',2.4,'off'],'ohne Vorgabe nur ein Hinweis');
  assert.deepEqual(plain(readings(part,{...settings,minPartLoadPercent:25})).single[1],['Teillast 5.0\u00a0kW',2.4,'low']);
  assert.equal(readings(row,{...settings,simultaneity:0.5}).single[0][0],'Auslegung','unter Gleichzeitigkeit 1 ist es der kleinste Lastfall');
  // Doppelte Steigleitung: jede Leitung wird einzeln bewertet
  assert.deepEqual(plain(readings(double,settings)),{small:[['Volllast',6.2,'low'],['Teillast 5.0\u00a0kW',8.6,'ok']],large:[['Volllast',15.6,'ok'],['Teillast','Öl verschließt','off']]});
  // Zu schnell: gezeigt wird der größte Wert, je Leitung und auch bei Teillast.
  assert.deepEqual(plain(readings({...row,riserVelocityMinMS:29.1,riserVelocityMaxMS:30.8},settings)).single[0],['Volllast',30.8,'high']);
  const fast=plain(readings({...double,riserSmallVelocityMS:9,riserSmallVelocityMaxMS:9.5,riserLargeVelocityMaxMS:31,partLoadVelocityMS:34,partLoadVelocityMaxMS:35},settings));
  assert.deepEqual([fast.small[0],fast.small[1],fast.large[0]],[['Volllast',9,'ok'],['Teillast 5.0\u00a0kW',35,'high'],['Volllast',31,'high']]);
  assert.equal(readings({...double,partLoadSmallOnly:false},settings).large[1][1],'bleibt offen');
  assert.equal(readings({...double,partLoadVelocityMS:undefined},settings).large[1][1],'immer 100 %');
  const result={settings,rows:[row,double],issues:[]};
  render(result,'e');assert.equal(drawn.at(-1)[0],'ok');assert.match(drawn.at(-1)[1],/^✓ .*innerhalb der Grenzen$/);assert.equal(drawn.at(-1)[2],row);
  render(result,'d');assert.match(current.textContent,/2 × 3\.0 m/);
  result.issues=[{type:'oil-return',edgeId:'e',severity:'check'}];render(result,'e');assert.equal(drawn.at(-1)[0],'check');
  result.issues=[{type:'oil-return',edgeId:'e',severity:'critical'}];render(result,'e');assert.equal(drawn.at(-1)[0],'limit');assert.match(drawn.at(-1)[1],/kritisch/);
  result.issues=[{type:'riser-velocity',edgeId:'e',severity:'critical'}];render(result,'e');assert.equal(drawn.at(-1)[0],'limit');assert.match(drawn.at(-1)[1],/^! Höchstgeschwindigkeit überschritten$/);
  result.issues=[{type:'riser-velocity',edgeId:'e',severity:'check'},{type:'oil-return',edgeId:'e',severity:'check'}];render(result,'e');assert.equal(drawn.at(-1)[0],'check');assert.match(drawn.at(-1)[1],/zu langsam und zu schnell/i);
  result.issues=[{type:'oil-return',edgeId:'e',severity:'critical'}];render(result,'e',true);assert.equal(drawn.at(-1)[0],'ok');assert.match(drawn.at(-1)[1],/^✓ Geprüft und bestätigt · .*kritisch$/,'der Hinweis bleibt sichtbar');
  result.issues=[{type:'velocity',edgeId:'e',severity:'critical'}];render(result,'e');assert.equal(drawn.at(-1)[0],'ok','das Saugrohr wird nicht hier bewertet');
  render(result,'fehlt');assert.deepEqual(plain(drawn.at(-1)),['limit','! Kein Ergebnis für diese Rohrstrecke.']);
  assert.doesNotMatch(html,/riserCheck|riser-fields/);
  // Die Felder stehen fest im Dialog und werden nicht bei jeder Zeichnung neu erzeugt.
  for(const id of ['riserSize','riserSmallSize','riserLargeSize','riserLength','riserDrawing','riserStatus'])assert.equal(html.split(`id="${id}"`).length,2,id);
  assert.match(html,/<label for="riserSmallSize">Kleine Leitung<\/label><select id="riserSmallSize">/);
  assert.match(html,/id="riserApply"[^>]*disabled/);
  assert.match(html,/id="riserCalcBadge"/);
  assert.ok(html.indexOf('src/riser-figure.js')<html.indexOf('src/app.js'));
  assert.ok(html.indexOf('src/riser-review.js')<html.indexOf('src/csv-export.js'));
  assert.match(html,/id="riserConfirm"[^>]*disabled hidden/);
});

test('Steigleitung prüft mit Laufstatus und übernimmt erst nach gesondertem Klick', async () => {
  const app=compactSource('src/app.js'),source=app.slice(app.indexOf('async function checkRiserDialog('),app.indexOf('  function resultEdgeOrder(')).trim(),actions=app.slice(app.indexOf('function syncRiserActions('),app.indexOf('  const riserLengthText=')).trim();
  const edge={id:'e',pipeRiser:true,pipeRiserLengthM:2},project={edges:[edge],lastResult:{rows:[]},resultStale:false,calibration:1};
  let closed=0;const dialog={_runId:0,dataset:{edgeId:'e'},open:true,close(){closed++;this.open=false}},size={value:'18x1'},length={value:'3,5',setAttribute(name,value){this[name]=value}},applyButton={disabled:true},confirmButton={disabled:true,hidden:true},note={},RiserReview=riserReview(),drawn=[],badge={},pending=[],candidates=[];
  const result={valid:true,rows:[{edgeId:'e',type:'suction'}],issues:[]},jobs=new Map();let saved=0,shown=0,now=100,tick;
  const ctx={project,RiserReview,RISER_ISSUES:RiserReview.ISSUES,RISER_SIZE_KEYS:['riserSizeId','riserSmallSizeId','riserLargeSizeId'],$:id=>({riserDialog:dialog,riserSize:size,riserLength:length,riserApply:applyButton,riserConfirm:confirmButton,riserReviewNote:note,riserCalcBadge:badge})[id],Editor:{parseDecimal:v=>Number(v.replace(',','.'))},
    projectForCalculation:()=>({edges:[{id:'e'}]}),settingsFromUI:()=>({}),RohrStoffdaten:{load:()=>{throw Error('Worker erwartet')}},
    RohrRunnerEngine:{},RohrKatalog:{},remember:()=>saved++,showResult:()=>shown++,updateLengthDisplays:()=>{},renderRiserPreview:()=>{},drawRiserFigure:(...args)=>drawn.push(args),
    ensureWorker:async()=>({postMessage:payload=>candidates.push(payload)}),pending:jobs,
    performance:{now:()=>now},setInterval:callback=>{tick=callback;return 1},clearInterval:()=>{}};
  const {checkRiserDialog:check,applyRiserDialog:apply}=runInNewContext(`(()=>{let runId=0;${actions};${source};return {checkRiserDialog,applyRiserDialog}})()`,ctx);
  const first=check();assert.match(badge.innerHTML,/BERECHNUNG LÄUFT/);assert.equal(drawn.at(-1)[0],'pending');assert.equal(edge.pipeRiserLengthM,2);assert.equal(applyButton.disabled,true);
  await new Promise(resolve=>setImmediate(resolve));now=1350;tick();assert.match(badge.innerHTML,/1\.3 s/);
  dialog._runId++;size.value='15x1';length.value='4';const second=check();
  await new Promise(resolve=>setImmediate(resolve));jobs.get(candidates[0].id).callback(result);await first;assert.equal(shown,0);
  jobs.get(candidates[1].id).callback(result);await second;
  assert.equal(candidates[1].project.edges[0].riserLengthM,4);
  assert.equal(edge.riserSizeId,undefined);assert.equal(edge.pipeRiserLengthM,2);assert.equal(saved,0);
  assert.equal(applyButton.disabled,false);assert.match(badge.innerHTML,/PRÜFUNG ABGESCHLOSSEN/);
  apply();assert.equal(edge.riserSizeId,'15x1');assert.equal(edge.pipeRiserLengthM,4);
  assert.equal(saved,1);assert.equal(shown,1);assert.equal(applyButton.disabled,true);assert.equal(closed,1);
  apply();assert.equal(saved,1);
  dialog.open=true;const repeat=check();await new Promise(resolve=>setImmediate(resolve));
  jobs.get(candidates[2].id).callback({...result,valid:false,issues:[{type:'suction',edgeIds:['e']},{type:'oil-return',edgeId:'andere'}]});await repeat;
  assert.match(badge.className,/valid/,'Mängel an anderer Stelle färben die Steigleitung nicht');
  const low=check();await new Promise(resolve=>setImmediate(resolve));
  jobs.get(candidates[3].id).callback({...result,valid:false,issues:[{type:'oil-return',edgeId:'e'}]});await low;
  assert.match(badge.className,/warning/);assert.match(badge.innerHTML,/PRÜFUNG ABGESCHLOSSEN/);
  assert.equal(saved,1);
  // „auto“ legt keine Größe fest; nach dem Zurücksetzen verschwinden auch die Größen der doppelten Ausführung.
  Object.assign(edge,{riserSmallSizeId:'12x1',riserLargeSizeId:'15x1',pipeRiserDouble:true});size.value='auto';dialog._reset=true;
  const automatic=check();await new Promise(resolve=>setImmediate(resolve));
  assert.equal('riserSizeId' in candidates[4].project.edges[0],false);
  jobs.get(candidates[4].id).callback(result);await automatic;apply();
  assert.deepEqual(JSON.parse(JSON.stringify(edge)),{id:'e',pipeRiser:true,pipeRiserLengthM:4});
  // Bei einem Hinweis: bestätigen oder offen lassen; eine geltende Bestätigung lässt sich aufheben.
  const flawed={valid:false,rows:[{edgeId:'e',type:'suction',riserSizeId:'22x1',riserLengthM:4}],issues:[{type:'oil-return',edgeId:'e',severity:'check',value:5.9,limit:7}]};
  const run=async()=>{dialog.open=true;dialog._reset=false;const done=check();await new Promise(resolve=>setImmediate(resolve));jobs.get(candidates.at(-1).id).callback(flawed);await done};
  assert.equal(confirmButton.hidden,true,'ohne Hinweis nichts zu bestätigen');
  await run();assert.deepEqual([confirmButton.hidden,confirmButton.disabled,note.hidden,applyButton.textContent],[false,false,false,'Übernehmen, offen lassen']);
  apply();assert.equal(edge.riserReview,undefined);
  await run();apply(true);assert.equal(edge.riserReview.issues[0].value,5.9);assert.equal(edge.riserReview.sizeId,'22x1');
  await run();assert.match(badge.className,/valid/);assert.equal(applyButton.textContent,'Bestätigung aufheben');
  apply();assert.equal(edge.riserReview,undefined);
});

test('PWA cached ausschließlich App-Dateien und keine Fehlerseiten', async () => {
  const listeners={},saved=[],scope='http://127.0.0.1:4173/';
  const self={registration:{scope},location:{origin:new URL(scope).origin},addEventListener:(type,handler)=>listeners[type]=handler};
  const caches={match:async()=>null,open:async()=>({put:async(path)=>saved.push(path)})};
  let response=new Response('ok',{status:200,headers:{'content-type':'text/html'}});
  runInNewContext(read('sw.js'),{self,caches,URL,fetch:async()=>response,Set,Promise});
  const request=(path,mode='no-cors',method='GET')=>{const event={request:{url:new URL(path,scope).href,mode,method},respondWith(promise){this.promise=promise}};listeners.fetch(event);return event};
  assert.equal(request('private/customer.pdf').promise,undefined);
  assert.equal(request('src/app.js','no-cors','POST').promise,undefined);
  assert.equal(request('unknown','navigate').promise,undefined);
  response=new Response('Fehler',{status:404,headers:{'content-type':'text/html'}});const missing=request('./','navigate');await missing.promise;
  await new Promise(resolve=>setImmediate(resolve));assert.equal(saved.length,0);
  response=new Response('Falscher Inhalt',{status:200,headers:{'content-type':'text/plain'}});await request('./','navigate').promise;
  await new Promise(resolve=>setImmediate(resolve));assert.equal(saved.length,0);
  response=new Response('App',{status:200,headers:{'content-type':'text/html'}});await request('./','navigate').promise;
  await request('src/app.js').promise;
  await new Promise(resolve=>setImmediate(resolve));assert.equal(saved.length,2);
});

test('Offline-Cache wechselt mit jeder Änderung an den Bibliotheken', async () => {
  const {vendorHash}=await import('../scripts/vendor-hash.mjs');
  assert.equal(read('sw.js').match(/VENDOR_HASH = '([^']*)'/)[1],vendorHash(),'node scripts/vendor-hash.mjs --write ausführen');
});

test('PWA-Aktivierung löscht nur alte RohrRunner-Caches', async () => {
  const listeners={},deleted=[];
  const self={registration:{scope:'http://127.0.0.1:4173/'},location:{origin:'http://127.0.0.1:4173'},clients:{claim:async()=>{}},addEventListener:(type,handler)=>listeners[type]=handler};
  const caches={keys:async()=>['rohrrunner-pwa-v41','rohrrunner-pwa-v42','rohrrunner-pwa-v42-connections','rohrrunner-pwa-v42-explicit-connections','rohrrunner-pwa-v42-update-links','other-app-cache'],delete:async name=>{deleted.push(name);return true}};
  runInNewContext(read('sw.js'),{self,caches,URL,Set,Promise});
  let work;listeners.activate({waitUntil:promise=>work=promise});await work;
  assert.deepEqual(deleted,['rohrrunner-pwa-v41','rohrrunner-pwa-v42','rohrrunner-pwa-v42-connections','rohrrunner-pwa-v42-explicit-connections','rohrrunner-pwa-v42-update-links']);
});

test('Desktop-Update entfernt nur den alten PWA-Cache und lädt die Oberfläche neu', async () => {
  const deleted=[],registered=[],registrations=[{scope:'http://tauri.localhost/',unregister:async()=>true}];
  let reloads=0;
  const serviceWorker={controller:{},getRegistrations:async()=>registrations,register:async path=>registered.push(path)};
  const caches={keys:async()=>['rohrrunner-pwa-v1','other-cache'],delete:async name=>{deleted.push(name);return true}};
  const window={__TAURI_INTERNALS__:{},caches,addEventListener:()=>{throw Error('Desktop darf keinen Service Worker registrieren')}};
  const location={origin:'http://tauri.localhost',protocol:'http:',reload:()=>reloads++};
  runInNewContext(read('src/desktop-cache.js'),{window,navigator:{serviceWorker},location,caches,console});
  runInNewContext(read('src/pwa.js'),{window,navigator:{serviceWorker},location,console});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(deleted,['rohrrunner-pwa-v1']);
  assert.equal(reloads,1);
  assert.deepEqual(registered,[]);
});

test('Browser registriert den PWA-Service-Worker weiterhin', () => {
  let onLoad,registration;
  const window={addEventListener:(type,handler)=>{if(type==='load')onLoad=handler}};
  const navigator={serviceWorker:{register:(path,options)=>{registration={path,options};return Promise.resolve()}}};
  runInNewContext(read('src/desktop-cache.js'),{window,navigator,location:{protocol:'http:'},console});
  runInNewContext(read('src/pwa.js'),{window,navigator,location:{protocol:'http:'},console});
  onLoad();
  assert.equal(registration.path,'./sw.js');
  assert.equal(registration.options.scope,'./');
});

test('Online-Versionscheck meldet neue Releases bei jedem Start und öffnet sie im Desktop-Browser', async () => {
  const run = async (tag,extra={},options={}) => {
    const parts={'[data-update-version]':{textContent:''},'[data-update-link]':{href:''},'[data-update-dismiss]':{onclick:null},'[data-update-error]':{hidden:true,textContent:''},'[data-update-copy]':{hidden:true,textContent:'',onclick:null}};
    const notice={hidden:true,querySelector:selector=>parts[selector]};
    const document={querySelector:()=>({textContent:'Version 1.2.2'}),getElementById:()=>notice};
    let requested='';
    const fetch=async url=>{requested=url;if(options.offline)throw Error('offline');return{ok:true,json:async()=>({tag_name:tag,...extra})}};
    const calls=[],copied=[];
    const window=options.desktop?{__TAURI__:{core:{invoke:(command,args)=>{calls.push({command,args});return options.desktopReject?Promise.reject(Error('browser')):Promise.resolve()}}}}:{};
    runInNewContext(read('src/update-check.js'),{document,fetch,window,navigator:{clipboard:{writeText:async text=>{copied.push(text)}}},console,AbortController,setTimeout,clearTimeout});
    await new Promise(resolve=>setImmediate(resolve));
    return{notice,parts,calls,copied,requested};
  };
  const newer=await run('v1.2.10');
  assert.match(newer.requested,/api\.github\.com\/repos\/MrK235\/RohrRunner\/releases\/latest$/);
  assert.equal(newer.notice.hidden,false);
  assert.equal(newer.parts['[data-update-version]'].textContent,'1.2.10');
  assert.equal(newer.parts['[data-update-link]'].href,'https://github.com/MrK235/RohrRunner/releases/tag/v1.2.10');
  newer.parts['[data-update-dismiss]'].onclick();
  assert.equal(newer.notice.hidden,true);
  assert.equal((await run('v1.2.10')).notice.hidden,false);
  const desktop=await run('v1.2.10',{}, {desktop:true});
  let prevented=false;
  await desktop.parts['[data-update-link]'].onclick({preventDefault(){prevented=true}});
  assert.equal(prevented,true);
  assert.deepEqual(JSON.parse(JSON.stringify(desktop.calls)),[{command:'open_release_page',args:{version:'1.2.10'}}]);
  const failed=await run('v1.2.10',{}, {desktop:true,desktopReject:true});
  await failed.parts['[data-update-link]'].onclick({preventDefault(){}});
  assert.equal(failed.parts['[data-update-error]'].hidden,false);
  assert.match(failed.parts['[data-update-error]'].textContent,/Browser konnte nicht geöffnet werden/);
  await failed.parts['[data-update-copy]'].onclick();
  assert.equal(failed.copied[0],failed.parts['[data-update-link]'].href);
  prevented=false;
  await newer.parts['[data-update-link]'].onclick({preventDefault(){prevented=true}});
  assert.equal(prevented,false);
  for(const [tag,extra] of [['v1.2.2',{}],['v1.1.99',{}],['v1.3.0',{prerelease:true}],['invalid',{}]]){
    assert.equal((await run(tag,extra)).notice.hidden,true);
  }
  assert.equal((await run('v1.2.10',{}, {offline:true})).notice.hidden,true);
  const desktopSource=read('src-tauri/src/lib.rs');
  assert.match(desktopSource,/generate_handler!\[\s*save_export_file,\s*open_release_page,/);
  // Beide Links führen zu fest eingetragenen Adressen; die Oberfläche kann keine eigenen übergeben.
  assert.match(desktopSource,/generate_handler!\[[^\]]*open_repository_page,/);
  assert.match(desktopSource,/async fn open_repository_page\(\) -> [^{]*\{\s*open_in_browser\(REPOSITORY\)\s*\}/);
  assert.match(read('index.html'),new RegExp(`class="brand" href="${desktopSource.match(/REPOSITORY: &str = "([^"]+)"/)[1]}"`));
  assert.match(desktopSource,/Command::new\("cmd"\)/);
  assert.match(desktopSource,/Command::new\("xdg-open"\)/);
});

test('Desktop-Konfiguration beschränkt Ressourcen und Testauswahl deckt Materiallisten ab', () => {
  const config=JSON.parse(read('src-tauri/tauri.conf.json'));
  assert.match(config.app.security.csp,/default-src 'self'/);
  assert.match(config.app.security.csp,/connect-src[^;]*https:\/\/api\.github\.com/);
  assert.match(config.app.security.csp,/object-src 'none'/);
  assert.match(config.app.security.csp,/worker-src 'self' blob:/);
  assert.match(read('scripts/test.mjs'),/tests\/materials\.test\.mjs/);
  assert.match(read('index.html'),/id="stage"[^>]*tabindex="0"[^>]*aria-describedby="canvasHint"/);
  assert.match(compactSource('src/app.js'),/!entry\.anywhere&&e\.target\.closest\?\.\('input,select,textarea,\[contenteditable\]'\)/);
});

test('browser shell ships local calculation assets and workflow controls', () => {
  const html=read('index.html'),worker=read('src/worker.js'),style=read('src/style.css'),app=compactSource('src/app.js'),thermo=read('src/stoffdaten.js'),launcher=read('RohrRunner.bat'),linuxLauncher=read('RohrRunner.sh'),manifest=read('manifest.webmanifest'),serviceWorker=read('sw.js'),pwa=read('src/pwa.js'),tauriConfig=read('src-tauri/tauri.conf.json'),tauriLib=read('src-tauri/src/lib.rs');
  assert.match(html, /rel="manifest" href="manifest\.webmanifest"/);
  assert.match(html, /src="vendor\/pdfjs\/pdf\.min\.js"/);
  assert.match(html, /src="vendor\/pdf-lib\/pdf-lib\.min\.js"/);
  assert.match(app, /vendor\/pdfjs\/pdf\.worker\.min\.js/);
  assert.doesNotMatch(html, /https:\/\/(?:cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)\/.*(?:pdf|pdf-lib)/);
  for(const path of ['data/pipe-catalog.js','data/secondary-fluids.js','src/stoffdaten.js','src/fast-data.js','src/engine.js','src/editor-core.js','src/app.js'])assert.ok(html.includes(path),`index.html: ${path}`);
  for(const path of ['../vendor/coolprop/coolprop-local.js','../data/pipe-catalog.js','../data/secondary-fluids.js','./stoffdaten.js','./fast-data.js','./engine.js'])assert.ok(worker.includes(path),`worker: ${path}`);
  assert.ok(worker.includes('self.document =')&&worker.includes('document.currentScript.src'),'worker supplies the Emscripten script URL without a browser document');
  for(const control of ['openPdf','exportPlanPdf','calibrate','calculate','exportCsv','projectFile','edgeList','riserDialog','riserSize','riserPreview'])assert.ok(html.includes(`id="${control}"`),`UI: ${control}`);
  for(const panel of ['panelTerminals','panelCalculation','panelResults'])assert.ok(html.includes(`id="${panel}"`),`sidebar tab panel: ${panel}`);
  assert.ok(html.includes('role="tablist"')&&html.includes('Kühlstellen</button>')&&html.includes('Berechnung</button>')&&html.includes('Ergebnis</button>'),'sidebar exposes the three workflow tabs');
  assert.ok(html.indexOf('id="calcBadge"')<html.indexOf('<main class="shell">')&&!html.includes('inspector-head'),'calculation status sits in the top header without a heading above the tabs');
  assert.ok(app.includes("setInspectorTab('panelResults')"),'successful calculation opens the result tab');
  assert.ok(app.includes("groupRows('Rohrleitungen','m',pipes"),'secondary-fluid material list uses a concise pipe heading');
  assert.ok(app.includes('RohrRunnerEngine.sizeLabel(size)')&&app.includes("new Option(autoSize?`${autoSize.label.replace(/ mm$/,'')} auto`:'Automatisch','auto')")&&app.includes('autoSizeIdFor(edge,type,row)')&&app.includes("directLimit?'limit':'check'"),'catalog labels, calculated sizes and manual selections remain available');
  assert.ok(style.includes('.result-section.check')&&style.includes('.result-section.limit')&&!style.includes('.result-section.valid'),'normal pipe sections have no green status highlight');
  assert.ok(app.includes('calibrationHover=svgPoint(e);drawNetwork()'),'calibration line updates while positioning the second point');
  assert.ok(style.includes('.shell')&&style.includes('.inspector')&&style.includes('.stage'));
  assert.match(style,/\.form-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\.form-grid label\{min-width:0\}\.form-grid select\{width:100%;min-width:0;max-width:100%/);
  assert.ok(style.includes('.inspector-tabs{')&&style.includes('background:#101920'),'sidebar tabs match the PDF toolbar background');
  assert.ok(style.includes('.canvas-toolbar{grid-column:1/3;grid-row:1}')&&style.includes('.rail{grid-column:1;grid-row:2/4}'),'PDF toolbar spans above the tool rail');
  for(const fluid of ['R513A','R448A','R744','R134A','R404A','R407C','R449A','R452A']) assert.ok(html.includes(fluid),`Kältemittel-Auswahl: ${fluid}`);
  assert.ok(html.includes('id="refrigerantModelNote"')&&app.includes("$('refrigerantModelNote').classList.toggle"),'new model fluids show the local-data limitation');
  assert.ok(app.includes("location.protocol==='file:'")&&app.includes("new Blob([window.RohrRunnerWorkerBundle]"),'file:// starts the bundled Blob worker');
  assert.ok(app.includes('window.__TAURI__?.core?.invoke')&&app.includes("invoke('save_export_file'")&&app.includes("invoke('save_export_file',bytes,{headers:"),'desktop exports use the native save dialog');
  assert.match(tauriConfig, /"withGlobalTauri": true/);
  assert.ok(tauriLib.includes('tauri_plugin_dialog')&&tauriLib.includes('blocking_save_file')&&/generate_handler!\[\s*save_export_file,\s*open_release_page,/.test(tauriLib),'Tauri registers the native export command');
  assert.ok(thermo.includes("new URL('../vendor/coolprop/coolprop-local.js', scriptBase)"));
  assert.ok(launcher.includes('scripts\\start.mjs'),'Windows launcher starts the server and opens the browser');
  assert.ok(linuxLauncher.includes('#!/usr/bin/env bash')&&linuxLauncher.includes('scripts/start.mjs')&&read('scripts/start.mjs').includes('xdg-open'),'Linux launcher starts the server and opens the browser');
  assert.ok(read('scripts/build-worker-bundle.mjs').includes('src/worker-bundle.js'),'worker bundle can be regenerated from local sources');
  assert.ok(read('src/worker-bundle.js').includes('window.RohrRunnerWorkerBundle = '),'generated standalone worker bundle exists');
  for(const fluid of ['R134A','R404A','R407C','R449A','R452A']) assert.ok(read('src/worker-bundle.js').includes(fluid),`offline worker: ${fluid}`);
  assert.match(manifest, /"display": "standalone"/);
  assert.match(manifest, /rohrRunner-192\.png/);
  assert.match(manifest, /rohrRunner-512\.png/);
  for(const asset of ['./index.html','./src/app.js','./src/riser-figure.js','./data/secondary-fluids.js','./src/project-store.js','./vendor/coolprop/coolprop-local.js'])assert.ok(serviceWorker.includes(asset),`PWA cache: ${asset}`);
  // Jedes Skript und Stylesheet der Oberfläche muss offline verfügbar sein.
  for(const [,asset] of html.matchAll(/(?:src|href)="((?:src|data|vendor)\/[^"]+)"/g))assert.ok(serviceWorker.includes(`'./${asset}'`),`PWA cache: ${asset}`);
  assert.doesNotMatch(serviceWorker,/'\.\/src\/worker-bundle\.js'|'\.\/vendor\/coolprop\/coolprop\.wasm'/);
  assert.match(pwa, /serviceWorker\.register\('\.\/sw\.js'/);
});
