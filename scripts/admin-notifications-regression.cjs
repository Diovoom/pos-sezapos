// Isolated tests for saved preferences, durable alert reservations and provider behavior.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {PGlite}=require("@electric-sql/pglite");
const ts=require("typescript");
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const a=uuid(1),b=uuid(2),c=uuid(3),ticket=uuid(4),event=uuid(5);
const source=fs.readFileSync("supabase/migrations/20261229035836_restore_admin_notifications.sql","utf8");
async function databaseTest(){
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create table profiles(id uuid primary key,email text,phone text,status text,created_at timestamptz default now());
    create table user_roles(user_id uuid,role text);
    create table audit_log(actor_id uuid,action text,details jsonb,created_at timestamptz default now());
    create table support_tickets(id uuid primary key);
    insert into auth.users values ('${a}'),('${b}'),('${c}');
    insert into profiles(id,email,status) values ('${a}','admin@sezapos.com','active'),('${b}','support@example.test','active'),('${c}','merchant@example.test','active');
    insert into user_roles values ('${a}','super_admin'),('${b}','support_admin'),('${c}','owner');
    insert into audit_log(actor_id,action,details) values ('${a}','admin.profile.update','{"notification_preferences":{"email":true,"urgent_cases":true,"live_chat":true,"sms":true}}');
    insert into support_tickets values ('${ticket}');
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant select on user_roles,profiles to service_role;`);
  await db.exec(source);
  const staff=(await db.query("select user_id,notification_preferences from admin_staff_profiles order by user_id")).rows;
  assert.equal(staff.length,2);assert.deepEqual(staff[0].notification_preferences,{email:true,urgent_cases:true,live_chat:true});
  assert.deepEqual(staff[1].notification_preferences,{});
  const claim=async(recipient,t,e,kind="urgent_case",ch="email")=>(await db.query("select claim_admin_support_alert($1,$2,$3,$4,$5) as id",[recipient,t,e,kind,ch])).rows[0].id;
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select * from admin_staff_profiles"));
  await assert.rejects(db.query("select * from admin_notification_deliveries"));
  await assert.rejects(claim(a,ticket,event));
  await db.exec("reset role; set role service_role");
  assert.equal(await claim(b,ticket,event),null);assert.equal(await claim(c,ticket,event),null);
  assert.equal(await claim(a,ticket,event,"urgent_case","sms"),null); // legacy SMS opt-in not imported
  const first=await claim(a,ticket,event);assert.match(first,/^[0-9a-f-]{36}$/);
  assert.equal(await claim(a,ticket,event),null);assert.equal(await claim(a,ticket,uuid(6)),null);
  await db.exec("reset role");
  await db.query("update admin_notification_deliveries set created_at=now()-interval '6 minutes'");
  await db.exec("set role service_role");
  assert.equal(await claim(a,ticket,event),null); // unique event survives cooldown
  assert.ok(await claim(a,ticket,uuid(6)));
  await db.exec("reset role");
  await db.query("update admin_staff_profiles set notification_preferences=notification_preferences||'{\"sms\":true}' where user_id=$1",[a]);
  for(let i=0;i<21;i++) await db.query("insert into support_tickets values ($1)",[uuid(100+i)]);
  await db.exec("set role service_role");
  for(let i=0;i<20;i++) assert.ok(await claim(a,uuid(100+i),uuid(200+i),"live_chat","sms"));
  assert.equal(await claim(a,uuid(120),uuid(220),"live_chat","sms"),null);
  await db.exec("reset role");await db.query("delete from user_roles where user_id=$1",[a]);
  await db.exec("set role service_role");assert.equal(await claim(a,uuid(120),uuid(221)),null);
  console.log("PASS staff preference recovery, server-only grants, role revocation, idempotency, cooldown and SMS cap");
 }finally{await db.close()}
}
async function dispatchTest(){
 const origin="https://admin.sezapos.com/admin/support/";
 const sent=[],outcomes=[],claims=new Set();
 let phoneVerified=true, failProvider=false, memberPhone="+15555550100";
 const js=ts.transpileModule(fs.readFileSync("src/lib/admin/support-alerts.server.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mocks={
  "@/lib/email/provider.server":{EmailProviderError:class extends Error{},sendSezaEmail:async x=>{sent.push(["email",x]);if(failProvider)throw Error("network");return{id:"email-provider-id"}}},
  "@/lib/support-email.server":{supportFrom:()=>"SEZA <example@example.test>"},
  "@/lib/sms/platform-config.server":{readPlatformSmsConfig:async()=>({status:"configured",settings:{provider:"twilio",enabled:true,credentials:{fixture:true}}})},
  "@/lib/sms/providers.server":{sendViaProvider:async(p,x)=>{sent.push(["sms",x]);return{ok:true,providerMessageId:"sms-provider-id"}}}
 };
 const mod={exports:{}};new Function("require","module","exports",js)(n=>{if(n in mocks)return mocks[n];throw Error("Unexpected import "+n)},mod,mod.exports);
 const admin={
  auth:{admin:{getUserById:async()=>({data:{user:{email:"verified@example.test",email_confirmed_at:"yes",phone:"15555550100",phone_confirmed_at:phoneVerified?"yes":null}}})}},
  rpc:async(_,x)=>{const key=x.p_event_id+x.p_channel;if(claims.has(key))return {data:null};claims.add(key);return {data:uuid(300+claims.size)}},
  from(table){const chain={select:()=>chain,in:()=>chain,eq:()=>chain,limit:()=>chain,maybeSingle:()=>Promise.resolve({data:{provider:"twilio",enabled:true,credentials:{fixture:true}}}),update:(x)=>{outcomes.push(x);return chain},then:(resolve)=>resolve({data:table==="user_roles"?[{user_id:a}]:table==="admin_staff_profiles"?[{user_id:a,phone:memberPhone,notification_preferences:{email:true,sms:true,live_chat:true}}]:null})};return chain}
 };
 const saved=process.env.RESEND_API_KEY;process.env.RESEND_API_KEY="fixture";
 try{
  const e={ticketId:ticket,eventId:event,ticketNumber:15,kind:"live_chat"};
  await mod.exports.notifyAdminSupportBestEffort(admin,e);
  await mod.exports.notifyAdminSupportBestEffort(admin,e);
  assert.equal(sent.length,2);assert.equal(sent[0][1].to,"verified@example.test");
  assert.equal(sent[1][1].to,"+15555550100");assert.ok(sent.every(x=>(x[1].body??x[1].text).includes(origin+ticket)));
  assert.equal(outcomes.filter(x=>x.status==="accepted").length,2);
  phoneVerified=false;failProvider=true;
  await mod.exports.notifyAdminSupportBestEffort(admin,{...e,eventId:uuid(20)});
  assert.equal(sent.filter(x=>x[0]==="sms").length,1);
  assert.deepEqual(outcomes.slice(-2).map(x=>x.status).sort(),["delivery_unknown","not_configured"]);
  console.log("PASS verified contacts only, one send per reservation, accepted vs unknown outcomes");
 }finally{if(saved===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=saved}
}
async function settingsTest(){
 const js=ts.transpileModule(fs.readFileSync("src/lib/admin/company-admin.functions.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const builder={middleware:()=>builder,inputValidator:()=>builder,handler:fn=>fn};
 let missing=true, saved;
 const user={id:a,email:"admin@sezapos.com"};
 const admin={auth:{getUser:async()=>({data:{user}})},from(table){
  let op="read";
  const chain={select:()=>chain,eq:()=>chain,maybeSingle:()=>chain,update:()=>{op="update";return chain},upsert:(x)=>{op="upsert";saved=x;return chain},insert:()=>chain,then:resolve=>{
   if(table==="user_roles")return resolve({data:[{role:"super_admin"}],error:null});
   if(table==="profiles")return resolve({data:op==="read"?{id:a,email:user.email}:null,error:null});
   if(table==="admin_staff_profiles"&&missing)return resolve({data:null,error:{code:"42P01",message:"relation admin_staff_profiles does not exist"}});
   return resolve({data:null,error:null});
  }};return chain;
 }};
 const mocks={"@tanstack/react-start":{createServerFn:()=>builder},"@/integrations/supabase/auth-middleware":{requireSupabaseAuth:{}},"@/lib/security/rate-limit":{authenticatedWriteRateLimit:{}},"@/integrations/supabase/client.server":{supabaseAdmin:admin}};
 const mod={exports:{}};new Function("require","module","exports",js)(n=>{if(n in mocks)return mocks[n];throw Error("Unexpected import "+n)},mod,mod.exports);
 const context={userId:a,supabase:admin};
 const profile={fullName:"Test founder",phone:"+15555550100",emailNotifications:true,urgentCaseNotifications:true,liveChatNotifications:false,smsNotifications:false};
 await assert.rejects(mod.exports.adminUpdateMyProfile({data:profile,context}),/preferences could not be saved/);
 missing=false;assert.equal((await mod.exports.adminUpdateMyProfile({data:profile,context})).ok,true);
 assert.deepEqual(saved.notification_preferences,{email:true,sms:false,urgent_cases:true,live_chat:false});
 await assert.rejects(mod.exports.adminUpdateMyProfile({data:{...profile,smsNotifications:true},context}),/verified account phone/);
 user.phone="15555550100";user.phone_confirmed_at="yes";
 assert.equal((await mod.exports.adminUpdateMyProfile({data:{...profile,smsNotifications:true},context})).ok,true);
 assert.equal(saved.notification_preferences.sms,true);
 console.log("PASS settings never falsely report saved preferences; verified matching number required");
}
(async()=>{await databaseTest();await dispatchTest();await settingsTest()})().catch(e=>{console.error(e);process.exitCode=1});
