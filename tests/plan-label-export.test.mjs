import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import '../src/editor-core.js';

const pdfSource=readFileSync(new URL('../src/plan-pdf.js',import.meta.url),'utf8');
const exportPdf = (context, background, part) => context.window.RohrRunnerPlanPdf.create({part,project:context.project,renderViewport:context.renderViewport,pdfPage:context.pdfPage,hasPlan:background,currentResult:context.project.lastResult,version:''},{sourceBytes:context.projectPdfBytes,edgePoints:context.edgePoints,riserMarkers:()=>[],layoutLabels:(scale,bounds)=>context.layoutNetworkLabels(bounds),format:context.format,calculationRows:context.calculationRows});

// Aufbereitete Rohrstreckenzeilen wie aus csv-export.js.
const pipeRows=lines=>[['Rohrstrecken (von der Kühlstelle zum Start)'],['Nr.','Von','Nach','Länge [m]','davon Zusatzlänge [m]','davon Steigleitung [m]','Saugleitung','Druckverlust SL [K]','Steigleitung Rohr','Steigleitung min. Geschwindigkeit [m/s]','Status'],...lines];
const A4=[595.28,841.89];

test('Plan-PDF führt alle Dimensionen lesbar und mehrseitig auf, auch mit Grundriss',async()=>{
  for(const background of [false,true]){
    const pages=[],font={widthOfTextAtSize:(text,size)=>text.length*size*.5};
    const doc={addPage(size){const page={size,text:[],lines:[],drawText(text,options){this.text.push({text,...options})},drawLine(options){this.lines.push(options)},drawRectangle(){},drawCircle(){},drawPage(){}};pages.push(page);return page},insertPage(index,size){const page=this.addPage(size);pages.splice(index,0,pages.pop());return page},embedFont:async()=>font,setTitle(){},setCreator(){},setProducer(){},embedPage:async()=>({}),save:async()=>new Uint8Array([1])};
    const PDFLib={PDFDocument:{create:async()=>doc,load:async()=>({getPage:()=>({})})},StandardFonts:{Helvetica:'regular',HelveticaBold:'bold'},rgb:(...values)=>values};
    const nodes=[],edges=[],entries=[];
    for(let i=0;i<140;i++){
      const a={id:`a${i}`,name:`T-${i}`,type:'junction',x:i,y:0},b={id:`b${i}`,name:`Kühlstelle-${i}`,type:'endpoint',x:i,y:5};nodes.push(a,b);
      const edge={id:`e${i}`,from:a.id,to:b.id,points:[a,b]};edges.push(edge);entries.push({edge,text:`${i+10}×1 mm`});
    }
    const sandbox={window:{PDFLib},PDFLib,project:{name:'Test',nodes,edges,settings:{},lastResult:{totalCoolingKW:0}},renderViewport:{width:1200,height:800},pdfPage:background?{rotate:0,view:[0,0,1200,800]}:null,pdfBytes:background?new Uint8Array([1]):null,projectPdfBytes:async()=>new Uint8Array([1]),baseScale:1,zoom:1,dirty:false,edgePoints:edge=>edge.points,layoutNetworkLabels:bounds=>{assert.ok(bounds.right>bounds.left);return{annotations:[{key:'dimension',text:'15×1 mm',x:10,y:15,leader:null},{key:'dimension',text:'18×1 mm',x:20,y:25,leader:{x:20,y:5}},{key:'length',text:'2,0 m',x:30,y:15,leader:null}],nodeLabels:new Map(),dimensionEntries:entries}},format:n=>String(n),document:{querySelector:()=>null}};
    sandbox.calculationRows=()=>pipeRows(entries.map((entry,i)=>[String(i+1),`Kühlstelle-${i}`,`T-${i}`,'5,00','0,00','0,00',entry.text,'0,10','','','OK']));
    runInContext(pdfSource,createContext(sandbox));
    await exportPdf(sandbox,background,'report');
    const reportCount=pages.length;
    await exportPdf(sandbox,background,'plan');
    assert.equal(pages.length-reportCount,background?2:1,'PDF Rohrnetz enthält nur die Pläne');
    assert.equal(pages.at(-1).lines.filter(line=>line.thickness===.7).length,1,'nur die verlegte Dimension erhält eine Zuordnungslinie');
    assert.ok(pages.length>=3);
    const list=pages.slice(0,-1).flatMap(page=>page.text);
    for(let i=0;i<140;i++){assert.ok(list.some(item=>item.text===`${i+10}×1`),entries[i].text);assert.ok(list.some(item=>item.text===`Kühlstelle-${i} – T-${i}`))}
    for(const page of pages.slice(0,background?-2:-1)){
      assert.deepEqual([...page.size],A4,'Bericht in A4 hochkant');
      for(const item of page.text){assert.ok(item.y>=20&&item.y<page.size[1]-40);assert.ok(item.x>=39&&item.x+font.widthOfTextAtSize(item.text,item.size)<=page.size[0]-39,item.text)}
    }
    assert.ok(pages[reportCount-1].text.some(item=>item.text===`Seite ${reportCount} von ${reportCount}`));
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
    const open=async part=>PDFLib.PDFDocument.load(await exportPdf(context,background,part)),plan=await open('plan'),report=await open('report');
    assert.equal(plan.getPageCount(),background?2:1,'mit Grundriss beide Pläne');
    for(const page of plan.getPages())assert.ok(page.getWidth()>1190,'Pläne in A3');
    assert.equal(plan.getTitle(),'Test · Rohrnetz');
    assert.ok(report.getPages().every(page=>Math.abs(page.getWidth()-A4[0])<.1&&Math.abs(page.getHeight()-A4[1])<.1),'Bericht in A4');
    assert.equal(report.getTitle(),'Test · Berechnung');
  }
});

test('Berechnungsbericht enthält Vorgaben, Ergebnisse und Material; Steigleitung ist der Strecke zugeordnet', async () => {
  for (const current of [true, false]) {
    const pages = [], font = {widthOfTextAtSize: (text, size) => text.length * size * .5};
    const doc = {addPage(size) { const page = {size, text: [], circles: [], drawText(text, options) {this.text.push({text, ...options})}, drawLine() {}, drawRectangle() {}, drawCircle(options) {this.circles.push(options)}, drawPage() {}}; pages.push(page); return page; }, insertPage(index, size) { const page = this.addPage(size); pages.splice(index, 0, pages.pop()); return page; }, embedFont: async () => font, setTitle() {}, setCreator() {}, setProducer() {}, save: async () => new Uint8Array([1])};
    const PDFLib = {PDFDocument: {create: async () => doc}, StandardFonts: {Helvetica: 'regular', HelveticaBold: 'bold'}, rgb: (...values) => values};
    const a = {id: 'a', name: 'Start', type: 'start', x: 0, y: 0}, b = {id: 'b', name: 'Kühlstelle', type: 'endpoint', x: 100, y: 0, coolingKW: 3};
    const edge = {id: 'e', from: 'a', to: 'b', points: [a, b], pipeRiser: true, pipeRiserLengthM: 4, extraLengthM: 2, zeta: 1.5, thermal: {suction: {mode: 'manual', sizeId: '16x1', deltaZ: 3}, liquid: {mode: 'auto', deltaZ: -2}}};
    const c = {id: 'c', name: 'C', type: 'junction', x: 50, y: -40}, d = {id: 'd', name: 'D', type: 'junction', x: 50, y: 40};
    const project = {name: 'Synthetisches Netz', calibration: .00005, nodes: [a, b, c, d], edges: [edge, {id: 'cross', from: 'c', to: 'd', points: [c, d]}], settings: {mode: 'refrigerant', evaporationC: -10, roughnessMicroM: 1.5}, lastResult: {totalCoolingKW: 3}};
    let calls = 0;
    const context = createContext({window: {PDFLib}});
    runInContext(pdfSource, context);
    for (const part of ['report', 'plan']) await context.window.RohrRunnerPlanPdf.create({part, project, currentResult: current ? project.lastResult : null}, {
      edgePoints: item => item.points, riserMarkers: () => globalThis.RohrRunnerEditor.riserMarkers(project, item => item.points), format: (number, digits) => Number(number).toFixed(digits),
      layoutLabels: () => ({annotations: [], nodeLabels: new Map(), dimensionEntries: []}),
      calculationRows: () => {calls++; return [['Auslegungsvorgaben'], ['Parameter', 'Wert', 'Einheit'], ['Verdampfung', '-10', '°C'], [], ...pipeRows([['1', 'Kühlstelle', 'Start', '9,00', '2,00', '4,00', '16×1 mm', '0,12', '15×1 mm', '7,30', 'OK']]), [], ['Hinweise'], ['Bewertung', 'Meldung'], ['Kritisch', 'Testmeldung']]},
      materialRows: () => {calls++; return [['Materialliste'], ['Pos.', 'Gruppe', 'Größe', 'Menge', 'Einheit'], ['1', 'Rohrleitung', '16×1 mm', '4,0', 'm'], ['2', 'Rohrleitung', '15×1 mm', '5,0', 'm'], [], ['Summen je Gruppe'], ['Gruppe', 'Menge', 'Einheit'], ['Rohrleitung', '9,0', 'm']]}
    });
    assert.ok(pages.at(-1).text.some(item => item.text === 'S'));
    assert.ok(pages.at(-1).text.some(item => item.text.includes('Steigleitung auf Strecke; Lage offen')));
    assert.ok(Math.abs(pages.at(-1).circles.find(circle => circle.borderWidth === 1).x - pages.at(-1).size[0] / 2) > 1, 'Markierung weicht der Kreuzung aus');
    const report = pages.slice(0,-1).flatMap(page => page.text.map(item => item.text));
    for (const text of ['Vorgaben je Rohrstrecke', 'Start – Kühlstelle', '16 × 1', '1,5', '-2', '-10 °C']) assert.ok(report.includes(text), text);
    assert.ok(report.some(text => text === 'Rohrrauheit'));
    assert.ok(report.some(text => text.includes('0,00005')));
    if (current) {
      assert.equal(calls, 2);
      for (const text of ['Rohrstrecken', '0,12', 'Steigleitungen', '7,30', 'Testmeldung', 'Materialliste', '4,0 m', '9,0 m']) assert.ok(report.includes(text), text);
    } else {
      assert.equal(calls, 0);
      assert.ok(report.some(text => text.includes('Keine aktuelle Berechnung')));
      assert.ok(!report.includes('0,12'));
    }
  }
});

test('Doppelte Steigleitung erscheint in Plan, Legende und Bericht mit beiden Rohren', async () => {
  const pages = [], font = {widthOfTextAtSize: (text, size) => text.length * size * .5};
  const page = () => ({text: [], drawText(text) {this.text.push(text)}, drawLine() {}, drawRectangle() {}, drawCircle() {}, drawPage() {}});
  const doc = {addPage() {const item = page(); pages.push(item); return item;}, insertPage(index) {const item = page(); pages.splice(index, 0, item); return item;}, embedFont: async () => font, setTitle() {}, setCreator() {}, setProducer() {}, save: async () => new Uint8Array([1])};
  const context = createContext({window: {PDFLib: {PDFDocument: {create: async () => doc}, StandardFonts: {}, rgb: () => 0}}});
  runInContext(pdfSource, context);
  const a = {id: 'a', name: 'Start', type: 'start', x: 0, y: 0}, b = {id: 'b', name: 'K1', type: 'endpoint', x: 100, y: 0, coolingKW: 3};
  const project = {name: 'Netz', calibration: .05, nodes: [a, b], edges: [{id: 'e', from: 'a', to: 'b', points: [a, b], pipeRiser: true, pipeRiserLengthM: 4, pipeRiserDouble: true, riserSmallSizeId: '15x1', riserLargeSizeId: '22x1'}], settings: {mode: 'refrigerant', minPartLoadPercent: 30}, lastResult: {totalCoolingKW: 3}};
  const rows = [['Rohrstrecken (von der Kühlstelle zum Start)'],
    ['Nr.', 'Von', 'Nach', 'Länge [m]', 'davon Steigleitung [m]', 'Saugleitung', 'Steigleitung Rohr', 'Steigleitung min. Geschwindigkeit [m/s]', 'Steigleitung Ausführung', 'Steigleitung zweites Rohr', 'Steigleitung Teillast [kW]', 'Steigleitung bei Teillast [m/s]', 'Status'],
    ['1', 'K1', 'Start', '9,00', '4,00', '28 × 1,5 mm', '15 × 1 mm', '9,10', 'doppelt', '22 × 1 mm', '6,25', '8,40', 'OK']];
  for (const part of ['report', 'plan']) await context.window.RohrRunnerPlanPdf.create({part, project, currentResult: project.lastResult}, {
    edgePoints: item => item.points, riserMarkers: () => globalThis.RohrRunnerEditor.riserMarkers(project, item => item.points), format: (number, digits) => Number(number).toFixed(digits),
    layoutLabels: () => ({annotations: [], nodeLabels: new Map(), dimensionEntries: []}), calculationRows: () => rows, materialRows: () => []});
  assert.ok(pages.at(-1).text.includes('S+') && !pages.at(-1).text.includes('S'));
  assert.ok(pages.at(-1).text.includes('S = Steigleitung, S+ = doppelt; Lage offen'));
  const report = pages.slice(0, -1).flatMap(item => item.text);
  for (const text of ['Minimale Teillast', '30 %', 'Bei Teillast', 'Ausführung', 'doppelt', '15 × 1', '22 × 1', '9,10', '6,25', '8,40', '2 × 4']) assert.ok(report.includes(text), text);
  assert.ok(report.join(' ').includes('15×1 + 22×1'), 'Vorgabe je Rohrstrecke nennt beide Rohre');
});

test('Plan-PDF benennt gedrehte Grundrisse, Kälteträger und fremde Buchstaben richtig', async () => {
  const texts = async ({ part = 'plan', rotate = 0, hasPlan = false, mode = 'refrigerant', name = 'Netz' }) => {
    const pages = [], winAnsi = /^[\u0020-\u007e\u00a0-\u00ff–—„“”‚‘’•…€ŠšŽžŒœŸƒˆ˜†‡‰‹›™]*$/;
    const font = { widthOfTextAtSize: (text, size) => { if (!winAnsi.test(text)) throw new Error('WinAnsi'); return text.length * size * .5; } };
    const page = () => { const item = { text: [], drawText(text) { font.widthOfTextAtSize(text, 1); this.text.push(text); }, drawLine() {}, drawRectangle() {}, drawCircle() {}, drawPage() {} }; return item; };
    const doc = { addPage() { const item = page(); pages.push(item); return item; }, insertPage(index) { const item = page(); pages.splice(index, 0, item); return item; }, embedFont: async () => font, setTitle() {}, setCreator() {}, setProducer() {}, embedPage: async () => ({}), save: async () => new Uint8Array([1]) };
    const context = createContext({ window: { PDFLib: { PDFDocument: { create: async () => doc, load: async () => ({ getPage: () => ({}) }) }, StandardFonts: {}, rgb: () => 0 } } });
    runInContext(pdfSource, context);
    await context.window.RohrRunnerPlanPdf.create({ part, project: { name, nodes: [{ id: 'a', name: 'Start', type: 'start', x: 1, y: 1 }], edges: [], settings: { mode } }, renderViewport: { width: 100, height: 100 }, pdfPage: { rotate, view: [0, 0, 100, 100] }, hasPlan, currentResult: null, version: '' },
      { sourceBytes: async () => null, edgePoints: () => [], riserMarkers: () => [], layoutLabels: () => ({ annotations: [], nodeLabels: new Map() }), format: String, settingText: key => ({ secondaryFluid: 'Wasser', fluid: 'R134a' })[key] });
    return pages.map(item => item.text);
  };
  const upright = await texts({ hasPlan: true }), rotated = await texts({ hasPlan: true, rotate: 90 });
  assert.equal(upright.length, 2); assert.ok(upright.at(-1).some(text => text.startsWith('Rohrnetz mit Grundriss')));
  assert.equal(rotated.length, 1); assert.ok(!rotated.flat().some(text => text.includes('mit Grundriss')));
  assert.ok(rotated.at(-1).some(text => text.includes('ohne Grundriss ausgegeben')));
  assert.ok(upright.at(-1).includes('Leitung · Beschriftung SL / FL')); assert.ok(upright.at(-1).includes('Rohrnetz · Kältemittel R134a') || upright.flat().some(text => text.includes('Kältemittel R134a')));
  const secondary = await texts({ mode: 'secondary' });
  assert.ok(secondary.at(-1).includes('Leitung · Beschriftung VL / RL')); assert.ok(secondary.at(-1).includes('Rohrnetz · Kälteträgerkreis · Wasser'));
  assert.ok((await texts({ part: 'report', mode: 'secondary' })).flat().some(text => text.includes('Kälteträgerkreis · Wasser')));
  assert.ok((await texts({ name: 'Łódź Çeşme ≥ 5 北' })).at(-1).includes('Lódz Çesme >= 5 ?'));
});

test('Schriftfeld und Bericht nennen Kunde, Projekt, Anlage und Bearbeiter; lange Angaben enden vor der Legende', async () => {
  const texts = async (part, details) => {
    const pages = [], font = { widthOfTextAtSize: (text, size) => text.length * size * .5 };
    const doc = { addPage(size) { const page = { size, text: [], drawText(text, options) { this.text.push({ text, ...options }); }, drawLine() {}, drawRectangle() {}, drawCircle() {}, drawPage() {} }; pages.push(page); return page; }, embedFont: async () => font, setTitle(title) { doc.title = title; }, setCreator() {}, setProducer() {}, save: async () => new Uint8Array([1]) };
    const context = createContext({ window: { PDFLib: { PDFDocument: { create: async () => doc }, StandardFonts: {}, rgb: () => 0 } } });
    runInContext(pdfSource, context);
    await context.window.RohrRunnerPlanPdf.create({ part, details, project: { name: 'NK-Verbund', nodes: [{ id: 'a', name: 'Start', type: 'start', x: 1, y: 1 }], edges: [], settings: {} } }, { edgePoints: item => item.points, riserMarkers: () => [], format: String, layoutLabels: () => ({ annotations: [], nodeLabels: new Map(), dimensionEntries: [] }) });
    return { title: doc.title, page: pages[0], list: pages.flatMap(page => page.text.map(item => item.text)) };
  };
  const details = { title: '2026-014 Umbau Filiale Nord', name: 'Umbau Filiale Nord', number: '2026-014', plant: 'NK-Verbund', customer: 'Musterkauf Handels KG', customerNumber: '', city: 'Musterstadt', person: 'Lena Brandt' };
  const plan = await texts('plan', details);
  assert.equal(plan.title, '2026-014 Umbau Filiale Nord · NK-Verbund · Rohrnetz');
  for (const text of ['2026-014 Umbau Filiale Nord', 'Musterkauf Handels KG · Musterstadt · Anlage NK-Verbund', 'Bearbeiter Lena Brandt']) assert.ok(plan.list.includes(text), text);
  assert.ok(plan.page.text.every(item => item.y > 28), 'alles bleibt über dem Seitenrand');
  const footer = plan.page.text.filter(item => item.x === 28).map(item => item.y);
  assert.equal(new Set(footer).size, footer.length, 'keine Zeile überdeckt eine andere');
  const long = await texts('plan', { ...details, customer: 'Kunde '.repeat(60) }), legend = long.page.size[0] / 2 - 90;
  assert.ok(long.page.text.filter(item => item.x === 28).every(item => item.x + item.text.length * item.size * .5 <= legend), 'Kunde ragt nicht in die Legende');
  const report = await texts('report', details);
  for (const text of ['Kunde', 'Musterkauf Handels KG', 'Projektnummer', '2026-014', 'Bearbeiter', 'Lena Brandt']) assert.ok(report.list.includes(text), text);
  assert.ok(!report.list.includes('Kundennummer'), 'fehlende Angaben entfallen');
  const plain = await texts('plan', { title: 'NK-Verbund', person: '' });
  assert.ok(plain.list.includes('NK-Verbund') && !plain.list.some(text => /Anlage|Bearbeiter/.test(text)), 'ohne Zuordnung bleibt das Schriftfeld wie bisher');
});
