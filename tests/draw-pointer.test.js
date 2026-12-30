import {test} from 'node:test';
import assert from 'node:assert/strict';
import {beginStroke,extendStroke,completeStroke,strokePoint} from '../src/assessment-centre/drawPointer.js';
const rect={left:10,top:20,width:400,height:200};
const ev=(pointerType='mouse',overrides={})=>({pointerType,pointerId:4,button:0,isPrimary:true,clientX:110,clientY:70,...overrides});
test('trackpad pointer can latch, while touch and pen continue contact drawing',()=>{
 assert.equal(beginStroke(ev(),rect,true).style,'latched');
 assert.equal(beginStroke(ev(),rect,false).style,'contact');
 assert.equal(beginStroke(ev('pen'),rect,true).style,'contact');
 assert.equal(beginStroke(ev('touch'),rect,true).style,'contact');
 assert.equal(beginStroke(ev('mouse',{button:2}),rect,true),null);
 assert.equal(beginStroke(ev('touch',{isPrimary:false}),rect,true),null);
});
test('normalises points for zoom and rejects unrelated pointers',()=>{
 assert.deepEqual(strokePoint(ev(),rect),[250,250]);
 const s=beginStroke(ev(),rect,true);
 assert.equal(extendStroke(s,ev('mouse',{pointerId:8}),rect),false);
 assert.equal(extendStroke(s,ev('mouse',{clientX:310,clientY:170,button:-1}),rect),true);
 assert.deepEqual(completeStroke(s),[250,250,750,750]);
 assert.deepEqual(completeStroke(beginStroke(ev('touch'),rect,false)),[250,250,251,250]);
});
