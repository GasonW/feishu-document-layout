const {test}=require('node:test');const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');
const normalize=vm.runInNewContext(fs.readFileSync('table-widths.js','utf8')+';normalizeColumnWidths');
test('legacy narrow tables retain proportions; damaged wide tables are rejected',()=>{assert.equal(JSON.stringify(normalize([20,80],800)),'[160,640]');assert.equal(normalize(Array(23).fill(100/23),820),null);assert.equal(normalize([1,99],820),null);});
test('pixel widths retain independent sizes and reject invalid data',()=>{assert.equal(JSON.stringify(normalize({mode:'px',cols:[80,320,500]},820)),'[80,320,500]');assert.equal(normalize({mode:'px',cols:[NaN]},820),null);});

test('legacy tables up to twelve columns retain usable proportional widths',()=>{
  assert.deepEqual(Array.from(normalize(Array(12).fill(100/12),1200)),Array(12).fill(100));
  assert.equal(normalize(Array(13).fill(100/13),1300),null);
  assert.equal(normalize([5.99,94.01],2000),null);
  assert.deepEqual(Array.from(normalize([6,94],2000)),[120,1880]);
});
