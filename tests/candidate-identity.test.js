import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateIdentity,mergeCandidateReference,needsCandidateName} from '../src/assessment-centre/candidateIdentity.js';

test('private display contains both visible fields without guessing',()=>{
 assert.deepEqual(candidateIdentity({candidate_name:'Synthetic Name',candidate_id:'001'}),{candidate_name:'Synthetic Name',candidate_id:'001',candidate_reference:'Synthetic Name (001)'});
 assert.equal(candidateIdentity({candidate_name:null,candidate_id:'0008'}).candidate_reference,'0008');
 assert.equal(candidateIdentity({candidate_name:'Synthetic Name',candidate_id:null}).candidate_reference,'Synthetic Name');
 assert.equal(candidateIdentity({candidate_name:null,candidate_id:null}).candidate_reference,null);
 assert.equal(mergeCandidateReference('0008',{candidate_name:'Synthetic Name',candidate_id:'0008'}),'Synthetic Name (0008)');
 assert.equal(mergeCandidateReference('Teacher confirmed name',{candidate_name:'Other Name',candidate_id:'0008'}),'Teacher confirmed name');
 assert.equal(mergeCandidateReference('001',{candidate_name:'Unmatched Name',candidate_id:'002'}),'001');
 assert.equal(needsCandidateName('001'),true);assert.equal(needsCandidateName('Synthetic Name (001)'),false);
});
