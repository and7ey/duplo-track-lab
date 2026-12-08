import { it } from 'vitest';
import { Alg } from '../src/engine/exact';
import { stepExact, type ExactPose } from '../src/engine/pose';
const key=(p:ExactPose)=>`${p.x.toString()}|${p.y.toString()}|${p.h}`;
function layers(start:ExactPose,k:number){
  const out:Map<string,ExactPose>[]=[]; let cur=new Map<string,ExactPose>();cur.set(key(start),start);out.push(cur);
  for(let d=0;d<k;d++){const next=new Map<string,ExactPose>();for(const p of cur.values())for(const ch of ['S','L','R'] as const){const q=stepExact(p,ch);const kk=key(q);if(!next.has(kk))next.set(kk,q);}out.push(next);cur=next;}
  return out;
}
function find(start:ExactPose, target:ExactPose, k:number){
  const A=layers(start,k), B=layers(target,k);
  for(let i=0;i<=k;i++)for(let j=0;j<=k;j++){const Bm=B[j];for(const pb of A[i].values()){const want=`${pb.x.toString()}|${pb.y.toString()}|${(pb.h+12)%24}`;if(Bm.has(want))return {i,j};}}
  return null;
}
it('custom arc transforms via stock pieces', () => {
  const R=Alg.sqrt3.mul(Alg.rat(64));
  const start=(h:number):ExactPose=>({x:Alg.zero,y:Alg.zero,z:Alg.zero,h});
  // 150 deg: x=32sqrt3, y=64sqrt3+96, b heading 10, mating end 22
  const up={x:Alg.rat(32).mul(Alg.sqrt3), y:Alg.rat(64).mul(Alg.sqrt3).add(Alg.rat(96)), z:Alg.zero, h:22};
  // -300 deg: x=96, y=32sqrt3, b heading 4, mating end 16
  const low={x:Alg.rat(96), y:Alg.rat(32).mul(Alg.sqrt3), z:Alg.zero, h:16};
  const t0=performance.now();
  for(const [name,target] of [['upper150',up],['lower-300',low]] as const){
    let res=null;
    for(const k of [8,9,10,11]){
      res=find(start(12),target,k);
      if(res){console.log(name,'reachable at',res,'k',k,'ms',Math.round(performance.now()-t0));break;}
    }
    if(!res)console.log(name,'not reachable up to',22,'ms',Math.round(performance.now()-t0));
  }
}, 120000);
