import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {performance} from 'node:perf_hooks';
const context=createContext({});
runInContext(readFileSync(new URL('../src/editor-core.js',import.meta.url),'utf8'),context);
const editor=context.RohrRunnerEditor;
for(const count of [100,1000,3000]){
  const nodes=[],edges=[];
  for(let i=0;i<count;i++){
    const a={id:`a${i}`,type:'junction',x:0,y:i*10},b={id:`b${i}`,type:'junction',x:100,y:i*10};
    nodes.push(a,b);edges.push({id:`e${i}`,from:a.id,to:b.id,points:[{x:a.x,y:a.y},{x:b.x,y:b.y}]});
  }
  const start=performance.now();editor.connectTopology({nodes,edges},()=>{throw Error('Unerwartete neue ID')});
  console.log(`${count} Leitungen: ${(performance.now()-start).toFixed(1)} ms`);
}
