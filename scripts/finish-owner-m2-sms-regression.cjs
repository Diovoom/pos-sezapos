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
 await test('branding and SMS migration enforces real tenant and server-only permissions',async()=>{
  const { PGlite }=require('@electric-sql/pglite');
  const db=new PGlite();
  const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
  const owner='00000000-0000-4000-8000-000000000011',other='00000000-0000-4000-8000-000000000012',manager='00000000-0000-4000-8000-000000000013';
  try {
   await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create type app_role as enum ('owner','manager');
    create table user_roles(user_id uuid,store_id uuid,role app_role);
    create function current_store_id() returns uuid language sql stable as $$select store_id from public.user_roles where user_id=auth.uid()$$;
    insert into user_roles values ('${owner}','${a}','owner'),('${other}','${b}','owner'),('${manager}','${a}','manager');
    alter table user_roles enable row level security;
    create policy read_self on user_roles for select to authenticated using (user_id=auth.uid());
    create table stores(id uuid,logo_url text,receipt_logo_url text,name text);
    insert into stores values ('${a}','https://example.test/legacy?token=old',null,'A');
    create table sms_settings(store_id uuid,credentials jsonb);
    insert into sms_settings values ('${a}','{"fixture":true}');
    alter table sms_settings enable row level security;
    create policy sms_settings_manage_store on sms_settings for all to authenticated using (true) with check (true);
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    insert into storage.buckets values ('product-images','product-images',false,null,null);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema auth,storage to anon,authenticated,service_role;
    grant all on all tables in schema public,storage to anon,authenticated,service_role;`);
   await db.exec(source('supabase/migrations/20261011013000_branding_and_platform_sms_security.sql'));
   await db.exec("insert into platform_sms_settings(credentials) values ('{\"fixture\":true}')");
   const as=async(id,role='authenticated')=>db.exec(`reset role; set role ${role}; select set_config('test.uid','${id}',false)`);
   await as(owner);
   await db.exec(`insert into storage.objects values ('store-branding','${a}/logo.png')`);
   await assert.rejects(db.exec(`insert into storage.objects values ('store-branding','${b}/wrong.png')`));
   assert.equal((await db.query('select name from storage.objects')).rows[0]?.name,a+'/logo.png');
   assert.equal((await db.query(`update storage.objects set name='${a}/new.png' returning name`)).rows.length,1);
   await assert.rejects(db.exec(`update storage.objects set name='${b}/wrong.png'`));
   await as(other);
   assert.equal((await db.query('select name from storage.objects')).rows.length,0);
   assert.equal((await db.query('delete from storage.objects returning name')).rows.length,0);
   await as(manager);
   assert.equal((await db.query('select name from storage.objects')).rows.length,0);
   await assert.rejects(db.exec(`insert into storage.objects values ('store-branding','${a}/manager.png')`));
   await as(owner);
   assert.equal((await db.query('delete from storage.objects returning name')).rows.length,1);
   for(const [id,role] of [[owner,'authenticated'],[manager,'authenticated'],['','anon']]){
    await as(id,role);
    await assert.rejects(db.query('select credentials from sms_settings'));
    await assert.rejects(db.query('select credentials from platform_sms_settings'));
   }
   await as(owner,'service_role');
   assert.equal((await db.query('select credentials from sms_settings')).rows.length,1);
   assert.equal((await db.query('select credentials from platform_sms_settings')).rows.length,1);
   await db.exec("reset role; update stores set name='Renamed'");
   assert.equal((await db.query('select logo_url from stores')).rows[0].logo_url,'https://example.test/legacy?token=old');
   await assert.rejects(db.exec("update stores set logo_url='https://example.test/new?token=bad'"));
   await db.exec("update stores set logo_url='https://example.test/logo.png'");
   const buckets=(await db.query('select id,public from storage.buckets order by id')).rows;
   assert.deepEqual(buckets,[{id:'product-images',public:false},{id:'store-branding',public:true}]);
  }finally{await db.close()}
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
  assert.ok(text.indexOf('readPlatformSmsConfig(admin)')<text.indexOf('"sms_settings"'));
  assert.match(text,/const settings = platformConfig \?\? storeConfig/);
  assert.match(text,/assertStoreFeature[\s\S]*feature: "sms_receipts"/);
  assert.match(text,/\.eq\("store_id", storeId\)/);
  assert.ok(!source('src/routes/_dashboard/settings.tsx').includes('SmsSettingsPanel'));
 });
 await test('platform SMS readiness comes only from safe database configuration, not arbitrary environment variables',async()=>{
  const config=load('src/lib/sms/platform-config.server.ts');
  const fixture={provider:'twilio',enabled:true,sender_id:'SEZA POS',credentials:{account_sid:'AC'+'a'.repeat(32),auth_token:'fixture-value',from_number:'+12025550123'}};
  const read=async(result)=>config.readPlatformSmsConfig({from(table){
    assert.equal(table,'platform_sms_settings');
    return {select:()=>({eq:()=>({maybeSingle:async()=>result})})};
  }});
  assert.equal((await read({data:null})).status,'not_configured');
  assert.equal((await read({data:{...fixture,enabled:false}})).status,'disabled');
  assert.equal((await read({data:{...fixture,credentials:{...fixture.credentials,from_number:''}}})).status,'invalid');
  assert.equal((await read({error:{code:'42501'}})).status,'unavailable');
  assert.equal((await read({data:fixture})).status,'configured');
  const health=source('src/routes/api/public/health.ts');
  assert.match(health,/readPlatformSmsConfig\(supabaseAdmin\)\)\.status/);
  assert.doesNotMatch(health,/process\.env\.TWILIO_/);
 });
 await test('Twilio uses verified numeric sending number and confirms only a valid accepted message ID',async()=>{
  const api=load('src/lib/sms/providers.server.ts');
  const fixture={to:'+12025550123',body:'Fixture only',senderId:'SEZA POS',credentials:{account_sid:'AC'+'a'.repeat(32),auth_token:'fixture-secret',from_number:'+12025550124'}};
  const original=global.fetch, calls=[];
  try{
   global.fetch=async(url,options)=>{calls.push(options);return Response.json({sid:'SM'+'b'.repeat(32),status:'queued',body:'private'}, {status:201})};
   const accepted=await api.sendViaProvider('twilio',fixture);
   assert.deepEqual(accepted,{ok:true,providerMessageId:'SM'+'b'.repeat(32)});
   assert.equal(new URLSearchParams(calls[0].body).get('From'),fixture.credentials.from_number);assert.ok(calls[0].signal);
   global.fetch=async()=>Response.json({message:'secret/raw'});
   const unknown=await api.sendViaProvider('twilio',fixture);assert.equal(unknown.ok,false);assert.equal(unknown.deliveryUnknown,true);
   global.fetch=async()=>Response.json({message:'sensitive-provider-data',code:21610},{status:400});
   const rejection=await api.sendViaProvider('twilio',fixture);assert.equal(rejection.ok,false);assert.match(rejection.error,/21610/);assert.doesNotMatch(JSON.stringify(rejection),/sensitive-provider-data/);
   global.fetch=async()=>{throw Error('private URL and token')};
   const ambiguous=await api.sendViaProvider('twilio',fixture);assert.equal(ambiguous.ok,false);assert.equal(ambiguous.deliveryUnknown,true);assert.doesNotMatch(JSON.stringify(ambiguous),/private URL/);
  }finally{global.fetch=original}
 });
 await test('SMS client never treats HTTP 200 without provider acknowledgment as success',async()=>{
  const original=global.fetch;
  const api=load('src/lib/sms/send.ts',{
   '@/integrations/supabase/client':{supabase:{auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})}}},
   '@/lib/native':{isNativeMode:()=>false},'@/lib/offline/db':{},'@/lib/offline/useOnline':{isOnlineNow:()=>true},
   '@/lib/errors/user-facing':{userFacingError:(_error,fallback)=>fallback}
  });
  const payload={to:'+12025550123',body:'fixture',saleId:'00000000-0000-4000-8000-000000000001'};
  try{
   global.fetch=async()=>Response.json({success:false});assert.equal((await api.sendSms(payload)).ok,false);
   global.fetch=async()=>Response.json({success:true});assert.equal((await api.sendSms(payload)).ok,false);
   global.fetch=async()=>Response.json({success:true,providerMessageId:'fixture-id',alreadySent:true});
   assert.deepEqual(await api.sendSms(payload),{ok:true,providerMessageId:'fixture-id',alreadySent:true});
  }finally{global.fetch=original}
 });
 await test('SMS delivery log allows server write claims only and keeps tenant read isolation in SQL',async()=>{
  const {PGlite}=require('@electric-sql/pglite'),db=new PGlite();
  try{
   await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table sms_send_log(store_id text,idempotency_key text,status text);
    alter table sms_send_log enable row level security;
    create policy same_store_read on sms_send_log for select to authenticated using(store_id=current_setting('test.store',true));
    create policy sms_send_log_insert_store on sms_send_log for insert to authenticated with check(true);
    create policy sms_send_log_update_store on sms_send_log for update to authenticated using(true);
    grant all on sms_send_log to authenticated,anon,service_role;
    insert into sms_send_log values('A','fixture','pending'),('B','fixture','sent');`);
   await db.exec(source('supabase/migrations/20261229035957_sms_log_server_write_only.sql'));
   await db.exec("set role authenticated;select set_config('test.store','A',false)");
   assert.deepEqual((await db.query("select store_id from sms_send_log")).rows,[{store_id:'A'}]);
   await assert.rejects(db.exec("insert into sms_send_log values('A','forged','sent')"));
   await assert.rejects(db.exec("update sms_send_log set status='sent'"));
   await db.exec("reset role;set role service_role");
   await assert.rejects(db.exec("insert into sms_send_log values('A','fixture','pending')"));
   await db.exec("insert into sms_send_log values('A',null,'pending'),('A',null,'pending')");
   await db.exec("update sms_send_log set status='sent' where store_id='A' and status='pending'");
   assert.equal((await db.query("select status from sms_send_log where store_id='A'")).rows[0].status,'sent');
  }finally{await db.close()}
 });
 await test('founder SMS test uses confirmed Auth phone, durable cap, saved config and redacted audit',async()=>{
  function harness(options={}){
   const sent=[],audits=[];let uses=0;
   const fixture={provider:'twilio',enabled:true,credentials:{account_sid:'AC'+'a'.repeat(32),auth_token:'fixture-secret',from_number:'+12025550124'}};
   const verified='12025550123';
   const createServerFn=()=>{const fn={middleware:()=>fn,inputValidator:()=>fn,handler:handler=>handler};return fn};
   const server={
    from(table){
     assert.equal(table,'audit_log');
     return {insert:async row=>{audits.push(row);return {error:options.auditError&&row.action.endsWith('started')?{code:'42501'}:null}}};
    },
    rpc:async(name,args)=>{
     assert.equal(name,'consume_api_rate_limit');assert.equal(args.p_limit,3);assert.equal(args.p_window_seconds,86400);
     assert.match(args.p_key_hash,/^[a-f0-9]{64}$/);assert.doesNotMatch(args.p_key_hash,new RegExp(verified));
     if(options.limitError)return {error:{code:'42501'}};
     return {data:[{allowed:uses++<3}]};
    }
   };
   const context={userId:'fixture-founder',supabase:{
    from(table){assert.equal(table,'user_roles');return{select:()=>({eq:async()=>({data:[{role:options.role??'super_admin'}]})})}},
    auth:{getUser:async()=>({data:{user:{id:'fixture-founder',email:options.email??'admin@sezapos.com',phone:verified,phone_confirmed_at:options.phoneConfirmed===false?null:'2026-01-01T00:00:00Z'}}})}
   }};
   const api=load('src/lib/admin/company-admin.functions.ts',{
    '@tanstack/react-start':{createServerFn},'@/integrations/supabase/auth-middleware':{requireSupabaseAuth:{}},'@/lib/security/rate-limit':{authenticatedWriteRateLimit:{}},
    '@/integrations/supabase/client.server':{supabaseAdmin:server},'@/lib/sms/platform-config.server':{readPlatformSmsConfig:async()=>({status:options.configStatus??'configured',settings:fixture})},
    'node:crypto':require('node:crypto'),
    '@/lib/sms/providers.server':{sendViaProvider:async(provider,args)=>{sent.push({provider,...args});return options.result??{ok:true,providerMessageId:'fixture-id'}}}
   });
   return {call:()=>api.adminSendSmsTest({context,data:{to:'+19999999999',body:'untrusted'}}),eligibility:()=>api.adminSmsTestEligibility({context}),sent,audits};
  }
  for(const options of [{role:'support_admin'},{email:'not-founder@example.test'},{phoneConfirmed:false},{configStatus:'disabled'},{configStatus:'not_configured'},{limitError:true},{auditError:true}]){
   const h=harness(options);await assert.rejects(h.call());assert.equal(h.sent.length,0);
  }
  const h=harness();
  assert.deepEqual(await h.eligibility(),{eligible:true,phoneVerified:true,providerReady:true});
  for(let i=0;i<3;i++)assert.deepEqual(await h.call(),{status:'accepted'});await assert.rejects(h.call(),/limit reached/);
  assert.equal(h.sent.length,3);assert.equal(h.sent[0].to,'+12025550123');assert.doesNotMatch(h.sent[0].body,/untrusted/);
  assert.equal(h.audits.length,6);assert.doesNotMatch(JSON.stringify(h.audits),/fixture-secret|12025550123|12025550124|fixture-id/);
  const rejected=harness({result:{ok:false,error:'sensitive'}});assert.deepEqual(await rejected.call(),{status:'failed'});assert.equal(rejected.audits.at(-1).details.status,'failed');
  const ambiguous=harness({result:{ok:false,error:'unknown',deliveryUnknown:true}});assert.deepEqual(await ambiguous.call(),{status:'delivery_unknown'});assert.equal(ambiguous.audits.at(-1).details.status,'delivery_unknown');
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
