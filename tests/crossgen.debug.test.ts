import { it } from 'vitest';
import { generateLayout } from '../src/domain/generate';
const inv={straight:50,curve:50,switch:50,level:50,crossing:4,bridge:2};
it('cross gen',()=>{
 for(let i=0;i<12;i++){
  try{const r=generateLayout({inventory:inv,fraction:1,generalOnly:true,seed:i+1});if(!r.ok){console.log(i,'fail',r.reason);continue;}console.log(i,r.layout.solverKind,'cross',r.layout.counts.crossing,'sw',r.layout.counts.switch,'flex',r.layout.flexMm,'total',r.layout.total,'note',r.note);}catch(e){console.log(i,'THROW',String(e));}
 }
},60000);
