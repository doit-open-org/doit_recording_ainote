const test = require('node:test');
const assert = require('node:assert/strict');
const { assertAudioCredits } = require('../src/utils/audioCredits');
const { hasActiveAudioSubscription, checkAudioAccess } = require('../src/utils/audioCredits');
test('creation and retranscription require recording and summary credits', () => {
  for (const operation of ['create', 'transcript']) {
    assert.throws(() => assertAudioCredits({balances:{recording:0,ai_credit:100}}, operation), /转写额度不足/);
    assert.throws(() => assertAudioCredits({balances:{recording:100,ai_credit:0}}, operation), /总结额度不足/);
    assert.doesNotThrow(() => assertAudioCredits({balances:{recording:1,ai_credit:1}}, operation));
  }
});
test('resummary does not require recording credits', () => {
  assert.doesNotThrow(() => assertAudioCredits({balances:{recording:0,ai_credit:1}}, 'summary'));
  assert.throws(() => assertAudioCredits({balances:{ai_credit:0}}, 'summary'));
});
test('empty or malformed balances do not allow submitting', () => {
  for (const info of [{balances:[]},{balances:{}},{},{balances:{recording:null,ai_credit:10}}])
    assert.throws(() => assertAudioCredits(info, 'create'));
});

test('only current active subscriptions in the relevant group grant access', () => {
  assert.equal(hasActiveAudioSubscription({list:[{target:1,end_time:2000}]},1000),true);
  for(const item of [{target:1,end_time:500},{target:1,end_time:2000,is_active:false},{target:1,end_time:2000,is_active:0},{target:1,end_time:2000,group_id:2}])
    assert.equal(hasActiveAudioSubscription({list:[item]},1000),false);
});

test('subscribers bypass device balance and resummary does not need device connectivity', async () => {
  const api={getUserSubscriptions:async()=>({info:{list:[{target:1,end_time:Date.now()+60000}]}}),getDeviceEntitlements:async()=>assert.fail('must not check device balance')};
  const identity={pid:'abcdef',manufacture:'123'};
  assert.deepEqual(await checkAudioAccess({api,getIdentity:async()=>identity,operation:'create'}),identity);
  await checkAudioAccess({api,getIdentity:async()=>assert.fail('not needed for resummary'),operation:'summary'});
});

test('non subscribers require credits, failed subscription query can still use device credits', async () => {
  const identity={pid:'abcdef',manufacture:'123'};
  const api={getUserSubscriptions:async()=>({info:{list:[]}}),getDeviceEntitlements:async()=>({info:{balances:{recording:0,ai_credit:0}}})};
  await assert.rejects(checkAudioAccess({api,getIdentity:async()=>identity,operation:'create'}),/不足/);
  api.getUserSubscriptions=async()=>{throw new Error('network')};
  api.getDeviceEntitlements=async()=>({info:{balances:{recording:10,ai_credit:10}}});
  assert.deepEqual(await checkAudioAccess({api,getIdentity:async()=>identity,operation:'create'}),identity);
});
