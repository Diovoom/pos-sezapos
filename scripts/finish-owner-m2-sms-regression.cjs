// Isolated regression checks. No live database operations or Stripe charges.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const source = p => fs.readFileSync(path.join(root,p),'utf8');
const ts = require('typescript');
let passed=0;
const test = async (name,fn) => { await fn();passed++;console.log('PASS '+name); };
function load(file,mocks={}) {
 const js=ts.transpileModule(source(file),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const m={exports:{}};
 new Function('require','module','exports',js)(n=>{if(n in mocks)return mocks[n];throw Error('Unexpected import '+n);},m,m.exports);
 return m.exports;
}
(async()=>{
 const wizard=source('src/routes/_dashboard/setup.tsx');
 await test('autosave continues without draft buttons or forced Finish screen',()=>{
  assert.match(wizard,/setTimeout\(\(\) => \{\s*void flush\(\)/);
  assert.doesNotMatch(wizard,/>Save draft</);
  assert.doesNotMatch(wizard,/Draft loaded|User Guide|<StepFinish/);
  assert.match(wizard,/if \(!result\.completed\) throw new Error/);
  assert.match(wizard,/navigate\(\{ to: "\/dashboard", replace: true \}\)/);
 });
 await test('branding creates public URL and never signs it', async()=>{
  const calls=[];const supabase={storage:{from(bucket){calls.push(['bucket',bucket]);return {
   upload:async(p,f,options)=>{calls.push(['upload',p,options]);return {error:null}},
   getPublicUrl:()=>({data:{publicUrl:'https://fixture.supabase.co/storage/v1/object/public/store-branding/store-A/logo.png'}})
  }}}};
  const b=load('src/lib/branding/store-logo.ts',{'@/integrations/supabase/client':{supabase}});
  const id='ca64939c-ba32-467d-b9c7-eb01f05d6510';
  const out=await b.uploadStoreLogo(id,'logo_url',{name:'test.png',type:'image/png',size:300});
  assert.ok(out.url.includes('/object/public/'));
  assert.ok(!out.url.includes('?token='));
  assert.equal(calls[0][1],'store-branding');
  assert.ok(calls[1][1].startsWith(id+'/logo_url-'));
  assert.equal(calls[1][2].upsert,false);
 });
 await test('legacy logo URLs remain readable but token text is never shown as filename',()=>{
  const b=load('src/lib/branding/store-logo.ts',{'@/integrations/supabase/client':{supabase:{}}});
  assert.equal(b.storeLogoFilename('https://host/storage/v1/object/sign/product-images/foo.png?token=abc'),'foo.png');
  assert.equal(b.storeLogoFilename('data:image/png;base64,test'),'Current logo');
 });
 await test('logo migration is public read with owner-only write and private product images unchanged',()=>{
  const sql=source('supabase/migrations/20261011013000_branding_and_platform_sms_security.sql');
  assert.match(sql,/VALUES \('store-branding', 'store-branding', true/);
  assert.match(sql,/ur\.role = 'owner'::public\.app_role/);
  assert.match(sql,/split_part\(name, '\/', 1\) = public\.current_store_id\(\)::text/);
  assert.doesNotMatch(sql,/UPDATE storage\.buckets[\s\S]*product-images/);
 });
 await test('SMS secrets are denied to merchant roles and never returned by Admin GET',()=>{
  const sql=source('supabase/migrations/20261011013000_branding_and_platform_sms_security.sql');
  const admin=source('src/lib/admin/company-admin.functions.ts');
  assert.match(sql,/REVOKE ALL ON TABLE public\.sms_settings FROM PUBLIC, anon, authenticated/);
  assert.match(sql,/REVOKE ALL ON TABLE public\.platform_sms_settings FROM PUBLIC, anon, authenticated/);
  assert.match(admin,/adminGetSmsProvider[\s\S]*?ensureFounder\(context\)/);
  const start=admin.indexOf('export const adminGetSmsProvider');const end=admin.indexOf('export const adminSaveSmsProvider');
  assert.ok(start>0&&end>start);
  assert.doesNotMatch(admin.slice(start,end),/return\s*\{[^}]*authToken/i);
 });
 await test('server-side receipts keep legacy SMS fallback',()=>{
  const text=source('src/routes/api/sms/send.ts');
  assert.ok(text.indexOf('"platform_sms_settings"')<text.indexOf('"sms_settings"'));
  assert.match(text,/const settings = platformConfig \?\? storeConfig/);
  assert.match(text,/assertStoreFeature[\s\S]*feature: "sms_receipts"/);
  assert.match(text,/\.eq\("store_id", storeId\)/);
  assert.ok(!source('src/routes/_dashboard/settings.tsx').includes('SmsSettingsPanel'));
 });
 await test('Stripe Account v2 missing livemode does not fabricate verification failure',()=>{
  const s=source('src/lib/stripe-reader-setup.server.ts');
  assert.match(s,/typeof account\.livemode === "boolean"/);
  assert.match(s,/account\.id !== state\.accountId/);
  assert.match(s,/accountSetupStep\(account\)/);
 });
 await test('M2 Connect USB is available during transient setup-status failures',()=>{
  const s=source('capacitor-shell/stubs/PaymentTerminalsPanel.tsx');
  assert.match(s,/\["reader", "retry", "location"\]\.includes\(setupStep\)/);
  assert.match(s,/Connect with USB/);
  assert.doesNotMatch(s,/disabled=\{disabled \|\| waiting \|\| setupBlocked\}/);
  assert.match(s,/await connectReader\(DRIVER, setStatus, \{ method: transport \}\)/);
 });
 await test('all TypeScript edits are syntactically valid',()=>{
   const files=['src/routes/_dashboard/setup.tsx','src/routes/_dashboard/settings.tsx','src/routes/api/sms/send.ts',
    'src/components/admin/PlatformSmsSettingsPanel.tsx','src/lib/branding/store-logo.ts','src/lib/admin/company-admin.functions.ts',
    'capacitor-shell/stubs/PaymentTerminalsPanel.tsx','src/components/settings/BusinessBrandingPanel.tsx',
    'src/components/pos/ReceiptDialog.tsx','src/lib/stripe-reader-setup.server.ts'];
   for(const file of files){const output=ts.transpileModule(source(file),{fileName:file,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});const errors=(output.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error);assert.equal(errors.length,0,file+': '+errors.map(e=>e.messageText).join(','));}
 });
 console.log(`PASS ${passed} completed SEZA fixes regressions`);
})().catch(e=>{console.error(e);process.exitCode=1;});
