// Admin operational read-model checks with in-memory fixture rows only.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const userId="admin-fixture";
const now=new Date().toISOString();
const earlier=new Date(Date.now()-86400000).toISOString();
function fixture(){
 const tables={
  user_roles:[{user_id:userId,role:"super_admin"}],
  stores:[{id:"store-a",name:"Fixture merchant",plan_status:"active",trial_ends_at:earlier}],
  device_registrations:[{id:"device-a",status:"active",last_seen_at:now}],
  support_tickets:[{id:"case-a",status:"open",priority:"urgent",chat_status:"waiting",assigned_admin_id:null,store_id:"store-a"}],
  merchant_billing_payments:[
   {id:"live-usd",store_id:"store-a",status:"paid",environment:"live",currency:"usd",amount_paid_cents:1000,stripe_subscription_id:"sub-live",billing_reason:"subscription_create",occurred_at:now},
   {id:"sandbox-usd",store_id:"store-a",status:"paid",environment:"sandbox",currency:"usd",amount_paid_cents:9000,stripe_subscription_id:"sub-test",billing_reason:"subscription_create",occurred_at:now},
   {id:"live-eur",store_id:"store-a",status:"paid",environment:"live",currency:"eur",amount_paid_cents:2000,stripe_subscription_id:"sub-live",billing_reason:"subscription_update",occurred_at:now},
  ],
  subscriptions:[{store_id:"store-a",environment:"sandbox",stripe_subscription_id:"sub-test"},{store_id:"store-a",environment:"live",stripe_subscription_id:"sub-live"}],
  audit_log:[{created_at:now,actor_email:"=1+1",action:"fixture",details:{ok:true}}],
 };
 const state={fail:null,oversizeSummary:false,oversizeAudit:false,coreCalls:0};
 const api={rpc:async()=>{state.coreCalls++;return{data:[{kind:"store",id:"store-a",store_id:"store-a",label:"Fixture",sublabel:""}],error:null}},auth:{getUser:async()=>({data:{user:{id:userId,email:"admin@example.test"}}})},from(table){
  const predicates=[],ops=[];let head=false,from=0,to=Infinity;
  const q=new Proxy({}, {get(_,key){
   if(key==="then")return(resolve,reject)=>Promise.resolve().then(()=>{
    if(state.fail?.(table,ops))return {data:null,count:null,error:{message:"database offline"}};
    let all=(tables[table]??[]).filter(row=>predicates.every(fn=>fn(row)));
    let count=all.length;const projection=ops.find(op=>op[0]==="select")?.[1];
    if(state.oversizeSummary&&table==="merchant_billing_payments"&&projection==="status,amount_paid_cents,currency,environment")count=1001;
    if(state.oversizeAudit&&table==="audit_log")count=1001;
    return {data:head?null:all.slice(from,to),count,error:null};
   }).then(resolve,reject);
   return(...args)=>{
    ops.push([key,...args]);
    const [column,v]=args;
    if(key==="select")head=!!args[1]?.head;
    if(key==="eq")predicates.push(row=>row[column]===v);
    if(key==="neq")predicates.push(row=>row[column]!==v);
    if(key==="in")predicates.push(row=>v.includes(row[column]));
    if(key==="gt")predicates.push(row=>row[column]>v);
    if(key==="gte")predicates.push(row=>row[column]>=v);
    if(key==="is")predicates.push(row=>row[column]===v);
    if(key==="not"&&v==="in")predicates.push(row=>!args[2].slice(1,-1).split(",").includes(row[column]));
    if(key==="not"&&v==="is")predicates.push(row=>row[column]!==args[2]);
    if(key==="limit")to=column;
    if(key==="range"){from=column;to=v+1}
    return q;
   };
  }});
  return q;
 }};
 const builder={middleware:()=>builder,inputValidator:()=>builder,handler:fn=>fn};
 const mocks={"@tanstack/react-start":{createServerFn:()=>builder},"@/integrations/supabase/auth-middleware":{requireSupabaseAuth:{}},"@/lib/security/rate-limit":{authenticatedWriteRateLimit:{}},"@/integrations/supabase/client.server":{supabaseAdmin:api},"@/lib/stripe.server":{},"@/lib/platform-roles":{PLATFORM_ROLES:["super_admin","support_admin"]}};
 function load(file){const js=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const m={exports:{}};new Function("require","module","exports",js)(n=>{if(n in mocks)return mocks[n];throw Error("Unexpected import "+n)},m,m.exports);return m.exports;}
 return {api,state,context:{supabase:api,userId},load};
}
async function staffMutationTest(){
 const targetId="staff-fixture", founderId="founder-fixture";
 const state={merchant:false,deleteFails:false,writes:[],authWrites:[],role:"support_admin"};
 const api={auth:{getUser:async()=>({data:{user:{id:founderId,email:"admin@sezapos.com"}}}),admin:{updateUserById:async(id,patch)=>{state.authWrites.push([id,patch]);return{data:{},error:null}},inviteUserByEmail:async()=>{throw Error("Unexpected invite")}}},from(table){
  let op="read",patch,filters={};
  const chain={select:()=>chain,eq:(k,v)=>{filters[k]=v;return chain},is:(k,v)=>{filters[k]=v;return chain},in:()=>chain,maybeSingle:()=>chain,update:x=>{op="update";patch=x;return chain},delete:()=>{op="delete";return chain},upsert:x=>{op="upsert";patch=x;return chain},insert:x=>{op="insert";patch=x;return chain},
   then(resolve){
    if(op==="read"&&table==="user_roles") return resolve({data:filters.user_id===founderId?[{role:"super_admin",store_id:null}]:[{role:state.merchant?"owner":state.role,store_id:state.merchant?"merchant":null}],error:null});
    if(op==="read"&&table==="profiles")return resolve({data:{id:targetId,email:"staff@example.test",full_name:"Staff",store_id:state.merchant?"merchant":null,status:"active"},error:null});
    if(op!=="read"){state.writes.push([table,op,patch]);if(table==="user_roles"&&op==="delete"&&state.deleteFails)return resolve({error:{message:"refused"},data:null});if(table==="user_roles"&&op==="update"){state.role=patch.role;return resolve({data:[patch],error:null});}}
    return resolve({data:null,error:null});
   }};return chain;
 }};
 const builder={middleware:()=>builder,inputValidator:()=>builder,handler:fn=>fn};
 const mocks={"@tanstack/react-start":{createServerFn:()=>builder},"@/integrations/supabase/auth-middleware":{requireSupabaseAuth:{}},"@/lib/security/rate-limit":{authenticatedWriteRateLimit:{}},"@/integrations/supabase/client.server":{supabaseAdmin:api}};
 const js=ts.transpileModule(fs.readFileSync("src/lib/admin/company-admin.functions.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,m={exports:{}};
 new Function("require","module","exports",js)(n=>{if(n in mocks)return mocks[n];throw Error("Unexpected import "+n)},m,m.exports);
 const context={userId:founderId,supabase:api};
 state.merchant=true;await assert.rejects(m.exports.adminUpdateCompanyStaff({context,data:{userId:targetId,role:"support_admin",reason:"fixture"}}),/verified SEZA company staff/);
 await assert.rejects(m.exports.adminDeactivateCompanyStaff({context,data:{userId:targetId,reason:"fixture"}}),/verified SEZA company staff/);
 assert.equal(state.writes.length,0);assert.equal(state.authWrites.length,0);
 state.merchant=false;
 await assert.rejects(m.exports.adminUpdateCompanyStaff({context,data:{userId:targetId,employmentStatus:"inactive",reason:"fixture"}}),/Use Deactivate staff/);
 await assert.rejects(m.exports.adminUpdateCompanyStaff({context,data:{userId:targetId,fullName:"Changed",role:"super_admin",reason:"fixture"}}),/valid non-founder/);
 assert.equal(state.writes.length,0);
 assert.equal((await m.exports.adminUpdateCompanyStaff({context,data:{userId:targetId,role:"operations_admin",reason:"fixture"}})).ok,true);
 assert.equal(state.role,"operations_admin");assert.ok(state.writes.some(x=>x[0]==="user_roles"&&x[1]==="update"));
 assert.ok(!state.writes.some(x=>x[0]==="user_roles"&&x[1]==="delete"));
 state.deleteFails=true;await assert.rejects(m.exports.adminDeactivateCompanyStaff({context,data:{userId:targetId,reason:"fixture"}}),/not revoked/);
 assert.equal(state.authWrites.length,0);
 console.log("PASS staff actions reject merchant accounts and invalid roles before writes; role swap is atomic; failed revoke never bans account");
}
(async()=>{
 const f=fixture(),company=f.load("src/lib/admin/company-admin.functions.ts"),admin=f.load("src/lib/admin/admin.functions.ts");
 const ctx={context:f.context};
 let result=await company.adminOperationsOverview(ctx);
 assert.equal(result.totals.active,1);
 assert.equal(result.totals.payment_volume_cents,1000);
 assert.equal(result.totals.payments_this_month,1);
 assert.deepEqual(result.unavailable,[]);
 f.state.fail=(table,ops)=>table==="stores"&&ops.some(op=>op[0]==="eq"&&op[1]==="plan_status"&&op[2]==="active");
 result=await company.adminOperationsOverview(ctx);
 assert.equal(result.partial,true);
 assert.ok(result.unavailable.includes("active"));
 assert.equal(result.totals.businesses,1);
 f.state.fail=null;
 console.log("PASS operations totals identify unavailable metrics; sandbox and other currencies excluded from live USD");
 let ledger=await company.adminListMerchantBillingPayments({...ctx,data:{environment:"all"}});
 assert.equal(ledger.count,3);assert.equal(ledger.summary.collected_cents,1000);
 ledger=await company.adminListMerchantBillingPayments({...ctx,data:{environment:"sandbox"}});
 assert.equal(ledger.summary.total,1);assert.equal(ledger.summary.collected_cents,0);
 f.state.oversizeSummary=true;ledger=await company.adminListMerchantBillingPayments({...ctx,data:{environment:"all"}});
 assert.equal(ledger.summary,null);assert.equal(ledger.summary_unavailable,true);
 f.state.oversizeSummary=false;
 console.log("PASS payment summary follows filter; incomplete ledger summary is not reported as zero or full");
 const conversions=await company.adminListTrialConversions({...ctx,data:{days:90}});
 assert.equal(conversions.summary.live,1);assert.equal(conversions.summary.sandbox,1);assert.equal(conversions.summary.revenue_cents,1000);
 assert.equal(conversions.rows.find(x=>x.environment==="live").subscription.environment,"live");
 console.log("PASS sandbox invoice does not hide live conversion or inflate actual revenue");
 let counts=await admin.adminTicketCounts(ctx);assert.equal(counts.active,1);assert.equal(counts.urgent,1);
 f.state.fail=(table,ops)=>table==="support_tickets"&&ops.some(op=>op[0]==="eq"&&op[1]==="priority");
 await assert.rejects(admin.adminTicketCounts(ctx),/queue counts/);f.state.fail=null;
 console.log("PASS support queue count failure is surfaced, not zero");
 const results=await admin.adminGlobalSearch({...ctx,data:{query:"case"}});
 assert.ok(results.results.some(r=>r.kind==="support"));assert.ok(results.results.some(r=>r.kind==="register"));assert.equal(f.state.coreCalls,1);
 // The account role is supplied by the server-side identity query, not the search input.

 f.state.oversizeAudit=true;const csv=await admin.adminExportAuditLogs({...ctx,data:{}});
 assert.ok(csv.csv.includes("'=1+1"));assert.equal(csv.truncated,true);
 console.log("PASS audit export spreadsheet protection and truncation disclosure");
 await staffMutationTest();
})().catch(e=>{console.error(e);process.exitCode=1});
