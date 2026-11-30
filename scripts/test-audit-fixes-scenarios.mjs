import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { tsImport } from 'tsx/esm/api';
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const users = { admin:id(1), buyer:id(2), seller:id(3), other:id(4), draft:id(5), blocked:id(6), moderator:id(7), fresh:id(8) };
const vendor=id(11), otherVendor=id(12), draftVendor=id(13), category=id(21), product=id(31), otherProduct=id(32), variant=id(41), otherVariant=id(42);

export async function runScenarios({ db, Client, config }) {
  let passed=0;
  const test=async(name,run)=>{await run();passed++;console.log(`PASS ${name}`);};
  const role=async(who,run,c=db)=>{
    await c.query('begin');
    try {
      const name=who==='anon'?'anon':who==='service'?'service_role':'authenticated';
      await c.query(`set local role ${name}`);
      await c.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({role:name,...(users[who]?{sub:users[who]}:{})})]);
      const result=await run(c);await c.query('commit');return result;
    } catch(e){await c.query('rollback');throw e;}
  };
  const rpc=async(c,name,params=[])=>{
    const args=params.map((_,i)=>`$${i+1}`).join(',');
    const query=['fn_media_usage','fn_claim_notification_emails'].includes(name)?`select coalesce(jsonb_agg(t),'[]') result from public.${name}(${args}) t`:`select public.${name}(${args}) result`;
    return (await c.query(query,params)).rows[0].result;
  };
  const refused=async run=>{
    try {const r=await run();assert.ok(r?.ok===false||r?.rowCount===0,`Expected refusal: ${JSON.stringify(r)}`);}
    catch(e){if(['42501','P0001','23505'].includes(e.code))return;throw e;}
  };
  const race=async jobs=>Promise.all(jobs.map(async([who,run])=>{const c=new Client(config);await c.connect();try{return await role(who,run,c);}finally{await c.end();}}));
  await db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");
  await db.query(`insert into public.roles(slug,name_ar,name_en,permissions) values('customer','Buyer','Buyer','[]'),('vendor','Seller','Seller','[]'),('staff','Staff','Staff','[]'),('admin','Admin','Admin','["*"]');`);
  for(const [name,uid] of Object.entries(users)){
    await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[uid,`${name}@audit.invalid`]);
    await db.query('insert into public.profiles(id,email,full_name,role,status) values($1,$2,$3,$4,$5)',[uid,`${name}@audit.invalid`,name,name==='admin'?'admin':name==='moderator'?'staff':['seller','other'].includes(name)?'vendor':'customer',name==='blocked'?'blocked':'active']);
  }
  await db.query(`
    insert into public.user_permissions(user_id,permission,granted) values('${users.moderator}','reviews.moderate',true);
    insert into public.governorates(id,name_ar,name_en,shipping_fee_piastres) overriding system value values(1,'Local','Local',100);
    insert into public.areas(id,governorate_id,name_ar,name_en) overriding system value values(1,1,'Local','Local');
    insert into public.vendor_levels(id,name_ar,name_en,rewards) values('${id(14)}','Base','Base','{"commission_percent":10}');
    insert into public.categories(id,slug_ar,slug_en,name_ar,name_en) values('${category}','audit','audit','Audit','Audit');
    insert into public.vendors(id,owner_id,slug,store_name_ar,store_name_en,status,verification_status,level_id) values
      ('${vendor}','${users.seller}','audit-seller','Seller','Seller','active','verified','${id(14)}'),
      ('${otherVendor}','${users.other}','audit-other','Other','Other','active','verified','${id(14)}'),
      ('${draftVendor}','${users.draft}','audit-draft','Draft','Draft','draft','unverified',null);
    insert into public.products(id,vendor_id,leaf_category_id,name_ar,name_en,slug_ar,slug_en,status) values
      ('${product}','${vendor}','${category}','Product','Product','audit-product','audit-product','approved'),
      ('${otherProduct}','${otherVendor}','${category}','Other','Other','audit-other','audit-other','approved');
    insert into public.variants(id,product_id,price_piastres,stock) values('${variant}','${product}',10000,1000),('${otherVariant}','${otherProduct}',20000,1000);
    insert into public.settings(key,value) values('payments','{"cod_max_total_piastres":500000,"cod_enabled":true}');
    insert into public.tags(id,name_ar,name_en,slug) values('${id(22)}','Tag','Tag','audit-tag');
    insert into public.vendor_documents(vendor_id,type,path,position) values('${draftVendor}','national_id','u/${users.draft}/front.webp',1),('${draftVendor}','national_id','u/${users.draft}/back.webp',2);
  `);
  const address={full_name:'Local buyer',phone_primary:'+201012345678',phone_alternate:'+201112345678',governorate_id:1,area_id:1,address1:'Local address'};
  const cart=async(who='buyer',two=false)=>{
    await db.query('delete from public.cart_items where user_id=$1',[users[who]]);
    for(const [v,p] of [[variant,product],...(two?[[otherVariant,otherProduct]]:[])])await db.query('insert into public.cart_items(user_id,variant_id,product_id,qty) values($1,$2,$3,1)',[users[who],v,p]);
  };
  const order=async(who='buyer',coupon=null,two=false)=>{await cart(who,two);return role(who,c=>rpc(c,'fn_create_order',[JSON.stringify({address,payment_method:'cod',coupon_code:coupon,attempt_key:randomUUID()})]));};
  // Adapt only PostgREST's relational JSON shape to the local wire driver.
  // Every read/RPC runs as the actual role: no prices, policies, ACLs or stock are mocked.
  const sqlClient=c=>({rpc:async(name,args)=>({data:await rpc(c,name,Object.values(args).map(v=>v!==null&&typeof v==="object"?JSON.stringify(v):v)),error:null}),from(table){
    let columns='*',filters=[],orders=[],values=[],single=false;
    const q={select(s){columns=s;return q;},eq(k,v){values.push(v);filters.push(`t.${k}=$${values.length}`);return q;},in(k,v){values.push(v);filters.push(`t.${k}=any($${values.length})`);return q;},is(k,v){assert.equal(v,null);filters.push(`t.${k} is null`);return q;},order(k,o){orders.push(`t.${k} ${o?.ascending===false?'desc':'asc'}`);return q;},maybeSingle(){single=true;return q;},async then(resolve,reject){try{
      let joins='';const pj=`to_jsonb(p)||jsonb_build_object('leaf',(select jsonb_build_object('path',path) from public.categories where id=p.leaf_category_id),'product_media',(select coalesce(jsonb_agg(to_jsonb(pm)),'[]') from public.product_media pm where pm.product_id=p.id))`;
      if(table==='cart_items'){assert.ok(!columns.includes('vendors!inner'));columns=`t.variant_id,t.qty,to_jsonb(v)||jsonb_build_object('products',${pj}) as variants`;joins='join public.variants v on v.id=t.variant_id join public.products p on p.id=v.product_id';}
      else if(table==='variants'){columns=`t.*,${pj} as products`;joins='join public.products p on p.id=t.product_id';}
      else assert.match(columns,/^[a-z_*, ]+$/);
      const result=await c.query(`select ${columns} from public.${table} t ${joins} ${filters.length?'where '+filters.join(' and '):''} ${orders.length?'order by '+orders.join(','):''}`,values);
      resolve({data:single?result.rows[0]??null:result.rows,error:null});
    }catch(e){reject(e);}}};return q;
  }});
  const {loadCheckoutQuote,priceCouponLines}=await tsImport('../app/features/checkout/pricing.server.ts',import.meta.url);
  const uncovered=(await db.query(`select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef and p.prorettype<>'trigger'::regtype
      and has_function_privilege('authenticated',p.oid,'execute')
      and p.prosrc ~* '(insert into|update public\\.|delete from|perform public\\.fn_)'
      and p.prosrc not like '%fn_assert_active_actor%' and p.prosrc not like '%has_permission(%'
      and p.proname not in ('fn_assert_active_actor','fn_assert_my_store_operational')`)).rows;
  assert.deepEqual(uncovered,[],'Every exposed mutation must check current profile status');
  console.log('PASS catalog audit: no unguarded authenticated definer mutations');
  let firstOrder;
  await test('C-01 no-store buyer: app quote and order succeed; raw vendors invisible and anon order refused',async()=>{
    await cart();await role('buyer',async c=>{
      assert.equal((await c.query('select * from public.vendors')).rowCount,0);assert.equal(await rpc(c,'own_vendor_id'),null);
      const q=await loadCheckoutQuote(sqlClient(c),users.buyer,{governorateId:1,areaId:1});assert.equal(q.lines.length,1);assert.equal(q.lines[0].listable,true);assert.equal(q.totals.total_piastres,10100);
    });firstOrder=await order();assert.equal(firstOrder.ok,true,JSON.stringify(firstOrder));await refused(()=>role('anon',c=>rpc(c,'fn_create_order',['{}'])));
  });
  await test('C-02 fixed/percent/scoped/exclusion/capped commission/companion: quote=order; invalid/ineligible refused',async()=>{
    for(const [code,type,value,scope,cap] of [['FIXED','fixed',1500,null,null],['PERCENT','percent',15,null,null],['SCOPED','fixed',500,vendor,null],['COMMISSION','commission_percent',100,vendor,300],['COMPANION','commission_percent',50,vendor,200]]){
      const cid=randomUUID();await db.query("insert into public.coupons(id,code,type,value,status,max_discount_piastres,pairs_with,stackable) values($1,$2,$3,$4,'active',$5,$6,true)",[cid,code,type,value,cap,code==='COMPANION'?'SCOPED':null]);
      if(scope)await db.query("insert into public.coupon_scopes(coupon_id,scope,ref_id,mode) values($1,'vendor',$2,'include')",[cid,scope]);
      if(code==='PERCENT')await db.query("insert into public.coupon_scopes(coupon_id,scope,ref_id,mode) values($1,'vendor',$2,'exclude')",[cid,otherVendor]);
      await cart('buyer',true);const q=await role('buyer',c=>loadCheckoutQuote(sqlClient(c),users.buyer,{governorateId:1,areaId:1,couponCode:code}));assert.equal(q.totals.coupon.ok,true);
      const created=await order('buyer',code,true);assert.equal(created.ok,true,`${code}: ${JSON.stringify(created)}`);
      const saved=(await db.query('select total_piastres,discount_piastres from public.orders where id=$1',[created.order_id])).rows[0];assert.equal(saved.total_piastres,q.totals.total_piastres,code);assert.equal(saved.discount_piastres,q.totals.discount_piastres,code);
      if(scope)assert.equal((await db.query('select coupon_discount_piastres from public.order_items where order_id=$1 and vendor_id=$2',[created.order_id,otherVendor])).rows[0].coupon_discount_piastres,0);
    }
    await refused(()=>order('buyer','NONEXISTENT'));
    assert.equal((await role('buyer',c=>rpc(c,'fn_apply_coupon',['SCOPED',JSON.stringify([{product_id:otherProduct,vendor_id:otherVendor,leaf_category_id:category,unit_price_piastres:20000,qty:1,on_sale:false}])]))).ok,false);
  });
  await test('C-03 own review edit/delete and moderation succeed; foreign mutations and privileged column refused',async()=>{
    const r=randomUUID();await db.query('insert into public.reviews(id,product_id,vendor_id,customer_id,rating) values($1,$2,$3,$4,4)',[r,product,vendor,users.buyer]);
    assert.equal((await role('buyer',c=>c.query("update public.reviews set rating=5,body='Own',status='pending' where id=$1",[r]))).rowCount,1);
    await refused(()=>role('other',c=>c.query("update public.reviews set body='Foreign' where id=$1",[r])));
    await refused(()=>role('buyer',c=>c.query('update public.reviews set customer_id=$1 where id=$2',[users.other,r])));
    assert.equal((await role('moderator',c=>c.query("update public.reviews set status='published' where id=$1",[r]))).rowCount,1);
    await refused(()=>role('other',c=>c.query('delete from public.reviews where id=$1',[r])));assert.equal((await role('buyer',c=>c.query('delete from public.reviews where id=$1',[r]))).rowCount,1);
  });
  await test('C-04 autosave safe draft; direct insert refused; independent insert safety trigger resets privilege fields',async()=>{
    const draft=await role('fresh',c=>rpc(c,'fn_vendor_autosave',[1,'{"slug":"fresh","store_name_ar":"Fresh"}']));const r=(await db.query('select * from public.vendors where id=$1',[draft.vendor_id])).rows[0];
    assert.equal(r.status,'draft');assert.equal(r.verification_status,'unverified');assert.equal(r.featured_permanent,false);assert.equal(r.level_id,null);
    await refused(()=>role('buyer',c=>c.query("insert into public.vendors(owner_id,slug,verification_status) values($1,'bypass','verified')",[users.buyer])));
    await db.query('begin');try{await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({role:'authenticated',sub:users.buyer})]);
      const unsafe=(await db.query("insert into public.vendors(owner_id,slug,verification_status,featured_permanent,commission_mode) values($1,'trigger-proof','verified',true,'fixed') returning *",[users.buyer])).rows[0];assert.equal(unsafe.verification_status,'unverified');assert.equal(unsafe.featured_permanent,false);assert.equal(unsafe.commission_mode,'inherit');
    }finally{await db.query('rollback');}
  });
  const group=(await db.query('select id from public.order_vendor_groups where order_id=$1',[firstOrder.order_id])).rows[0].id;
  const withdrawal=randomUUID();await db.query("insert into public.withdrawal_requests(id,vendor_id,amount_piastres,method,requested_by) values($1,$2,1000,'bank',$3)",[withdrawal,vendor,users.seller]);
  await db.query("update public.order_vendor_groups set shipping_mode='vendor',vendor_ship_status='approved' where id=$1",[group]);
  await test('C-05 no-store buyer, foreign seller, blocked JWT: four RPCs refused; own operations succeed',async()=>{
    for(const who of ['buyer','other','blocked'])for(const [name,args] of [['fn_update_group_status',[group,'cancelled','Unauthorized']],['fn_vendor_set_fulfillment',[group,'handed_to_carrier','']],['fn_request_vendor_shipping',[group]],['fn_cancel_withdrawal',[withdrawal,'No']]])await refused(()=>role(who,c=>rpc(c,name,args)));
    const fulfillment=await role('seller',c=>rpc(c,'fn_vendor_set_fulfillment',[group,'handed_to_carrier','Owner']));
    assert.equal(fulfillment.ok,true,JSON.stringify(fulfillment));
    assert.equal((await role('seller',c=>rpc(c,'fn_update_group_status',[group,'out_for_delivery','Owner']))).ok,true);
    assert.equal((await role('seller',c=>rpc(c,'fn_cancel_withdrawal',[withdrawal,'Owner']))).ok,true);
    const o=await order();const g=(await db.query("update public.order_vendor_groups set shipping_mode='vendor' where order_id=$1 returning id",[o.order_id])).rows[0].id;
    assert.equal((await role('seller',c=>rpc(c,'fn_request_vendor_shipping',[g]))).ok,true);
  });
  await test('H-01 admin vendor edits succeed; buyer/foreign/blocked, privileged patch and stale id refused',async()=>{
    assert.equal((await role('admin',c=>rpc(c,'fn_admin_edit_vendor',[vendor,'{"featured_permanent":true,"socials":{"x":"local"}}']))).ok,true);
    for(const who of ['buyer','other','blocked'])await refused(()=>role(who,c=>rpc(c,'fn_admin_edit_vendor',[vendor,'{"featured_permanent":true}'])));
    await refused(()=>role('admin',c=>rpc(c,'fn_admin_edit_vendor',[randomUUID(),'{}'])));await refused(()=>role('admin',c=>rpc(c,'fn_admin_edit_vendor',[vendor,'{"verification_status":"verified"}'])));
  });
  await db.query("insert into public.vendor_documents(vendor_id,type,path,position) values($1,'national_id','active-front',1),($1,'national_id','active-back',2),($2,'national_id','other-front',1),($2,'national_id','other-back',2)",[vendor,otherVendor]);
  await test('H-02 draft onboarding succeeds; active, suspended and no-store/blocked submissions refused',async()=>{
    const data=JSON.stringify({store_name_ar:'Draft',store_name_en:'Draft',slug:'audit-draft',category_ids:[category],governorate_id:1,area_id:1,terms_version:'1.0',terms_signature:'Draft'});
    const r=await role('draft',c=>rpc(c,'fn_vendor_onboard',[data]));assert.ok(r.vendor_id||r.ok||r.status,JSON.stringify(r));
    for(const who of ['seller','buyer','blocked'])await refused(()=>role(who,c=>rpc(c,'fn_vendor_onboard',[data])));
    await db.query("update public.vendors set status='suspended' where id=$1",[otherVendor]);await refused(()=>role('other',c=>rpc(c,'fn_vendor_onboard',[data])));await db.query("update public.vendors set status='active' where id=$1",[otherVendor]);
  });
  await test('H-03 active buyer order/profile write succeeds; blocked JWT order/cart/autosave/profile mutations refused',async()=>{
    assert.equal((await order()).ok,true);await refused(()=>order('blocked'));await refused(()=>role('blocked',c=>rpc(c,'fn_vendor_autosave',[1,'{}'])));await refused(()=>role('blocked',c=>rpc(c,'fn_cart_remove',[variant])));
    await refused(()=>role('blocked',c=>c.query("update public.profiles set full_name='Changed' where id=$1",[users.blocked])));assert.equal((await role('buyer',c=>c.query("update public.profiles set full_name='Active' where id=$1",[users.buyer]))).rowCount,1);
  });
  await db.query("insert into storage.buckets(id,name,public) values('media','media',true),('documents','documents',false),('contact','contact',false)");
  await test('H-04 service writes all upload buckets/contact messages; anon/authenticated final INSERT/UPDATE bypass refused',async()=>{
    for(const bucket of ['media','documents','contact']){
      const name=`u/${users.buyer}/${randomUUID()}.webp`;
      assert.equal((await role('service',c=>c.query('insert into storage.objects(bucket_id,name) values($1,$2)',[bucket,name]))).rowCount,1);
      for(const who of ['buyer','blocked','anon']){
        await refused(()=>role(who,c=>c.query('insert into storage.objects(bucket_id,name) values($1,$2)',[bucket,`u/${users[who]??users.buyer}/${randomUUID()}.webp`])));
        await refused(()=>role(who,c=>c.query("update storage.objects set metadata='{}' where bucket_id=$1 and name=$2",[bucket,name])));
      }
    }
    const insert="insert into public.contact_messages(kind,name,email,subject,message,topic,attachments) values('customer','Local','local@audit.invalid','Local subject','Local message','other','[]')";
    assert.equal((await role('service',c=>c.query(insert))).rowCount,1);
    for(const who of ['anon','buyer','blocked'])await refused(()=>role(who,c=>c.query(insert)));
  });
  await test('H-05 owner can remove unused documents; verified evidence deletion/overwrite and foreign deletion refused',async()=>{
    const verified=`u/${users.seller}/verified.webp`,unused=`u/${users.seller}/unused.webp`;
    await db.query("insert into storage.objects(bucket_id,name) values('documents',$1),('documents',$2)",[verified,unused]);
    await db.query("insert into public.vendor_documents(vendor_id,type,path,status) values($1,'national_id',$2,'verified')",[vendor,verified]);
    const remove=(who,name)=>role(who,async c=>{await c.query("set local storage.allow_delete_query='true'");return c.query("delete from storage.objects where bucket_id='documents' and name=$1",[name]);});
    await refused(()=>remove('seller',verified));await refused(()=>remove('other',unused));assert.equal((await remove('seller',unused)).rowCount,1);
    await refused(()=>role('seller',c=>c.query("update storage.objects set metadata='{}' where name=$1",[verified])));
    // Independently prove the restrictive policy still protects evidence if UPDATE is regranted.
    await db.query('begin');try{await db.query('grant update on storage.objects to authenticated');await db.query('set local role authenticated');await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({role:'authenticated',sub:users.seller})]);assert.equal((await db.query("update storage.objects set metadata='{}' where name=$1",[verified])).rowCount,0);}finally{await db.query('rollback');}
  });
  await test('H-06 caller RLS: own and admin references visible; foreign private profile/draft product labels hidden',async()=>{
    const file=`u/${users.seller}/private.webp`,privateProduct=randomUUID();
    await db.query('update public.profiles set avatar_url=$1 where id=$2',[file,users.seller]);
    await db.query("insert into public.products(id,vendor_id,leaf_category_id,name_ar,name_en,slug_ar,slug_en,status) values($1,$2,$3,'Private name','Private name','private','private','draft')",[privateProduct,vendor,category]);
    await db.query('insert into public.product_media(product_id,path) values($1,$2)',[privateProduct,file]);
    const own=await role('seller',c=>rpc(c,'fn_media_usage',[file]));assert.ok(own.some(r=>r.ref_type==='profile_avatar'));assert.ok(own.some(r=>r.ref_type==='product'));
    for(const who of ['buyer','other'])assert.equal((await role(who,c=>rpc(c,'fn_media_usage',[file]))).length,0);
    assert.ok((await role('admin',c=>rpc(c,'fn_media_usage',[file]))).length>=2);
    await refused(()=>role('anon',c=>rpc(c,'fn_media_usage',[file])));
  });
  await test('H-07 atomic OTP: one concurrent correct consumer, five counted guesses, issuance budget; user roles denied',async()=>{
    const phone='+201222222222',code='123456';let otp=randomUUID();
    const issue=(otp,phone)=>role('service',c=>rpc(c,'fn_issue_phone_code',[otp,phone,'reset',users.buyer,createHash('sha256').update(`${otp}:${code}`).digest('hex'),null]));
    assert.equal((await issue(otp,phone)).ok,true);
    const correct=await race(Array.from({length:8},()=>['service',c=>rpc(c,'fn_check_phone_code',[phone,'reset',code,null])]));assert.equal(correct.filter(r=>r.ok).length,1);
    assert.equal((await issue(randomUUID(),phone)).reason,'too_soon');
    const wrongPhone='+201333333333';otp=randomUUID();assert.equal((await issue(otp,wrongPhone)).ok,true);
    await race(Array.from({length:12},()=>['service',c=>rpc(c,'fn_check_phone_code',[wrongPhone,'reset','999999',null])]));
    assert.equal((await db.query('select attempts from public.phone_codes where id=$1',[otp])).rows[0].attempts,5);
    assert.equal((await role('service',c=>rpc(c,'fn_check_phone_code',[wrongPhone,'reset',code,null]))).ok,false);
    const sendPhone='+201444444444';const issued=await race(Array.from({length:6},()=>['service',c=>{const n=randomUUID();return rpc(c,'fn_issue_phone_code',[n,sendPhone,'verify',null,'test-hash',null]);}]));assert.equal(issued.filter(r=>r.ok).length,1);
    for(const [limitedPhone,count,minutes] of [['+201555555555',3,2],['+201666666666',10,20]]){
      await db.query("insert into public.phone_codes(phone,purpose,code_hash,expires_at,consumed_at,created_at) select $1,'verify','old',now()-interval '1 minute',now(),now()-$3*interval '1 minute'-n*interval '1 second' from generate_series(1,$2::integer) n",[limitedPhone,count,minutes]);
      assert.equal((await issue(randomUUID(),limitedPhone)).reason,'too_many');
    }
    for(const who of ['buyer','other','anon'])await refused(()=>role(who,c=>rpc(c,'fn_check_phone_code',[phone,'reset',code,null])));
    await refused(()=>role('buyer',c=>rpc(c,'fn_issue_phone_code',[randomUUID(),'+201777777777','verify',users.buyer,'local-hash',null])));
  });
  await test('H-08 cancellation race restores stock once; approve/cancel withdrawals has one winner; foreign actors refused',async()=>{
    const created=await order();const g=(await db.query('select id from public.order_vendor_groups where order_id=$1',[created.order_id])).rows[0].id;
    const before=(await db.query('select stock from public.variants where id=$1',[variant])).rows[0].stock;
    const outcomes=await race(Array.from({length:4},()=>['admin',c=>rpc(c,'fn_update_group_status',[g,'cancelled','Local cancel'])]));assert.equal(outcomes.filter(r=>r.ok).length,1);
    assert.equal((await db.query('select stock from public.variants where id=$1',[variant])).rows[0].stock,before+1);
    const cross=await order();const cg=(await db.query('select id from public.order_vendor_groups where order_id=$1',[cross.order_id])).rows[0].id;
    const crossStock=(await db.query('select stock from public.variants where id=$1',[variant])).rows[0].stock;
    const crossResults=await race([['buyer',c=>rpc(c,'fn_cancel_order',[cross.order_id,'Buyer cancel'])],['admin',c=>rpc(c,'fn_update_group_status',[cg,'cancelled','Admin cancel'])]]);
    assert.equal(crossResults.filter(r=>r.ok).length,1);assert.equal((await db.query('select stock from public.variants where id=$1',[variant])).rows[0].stock,crossStock+1);
    // Group cancellation followed by a whole-order cancel must not restore that group again.
    const mixed=await order('buyer',null,true);const mg=(await db.query('select id from public.order_vendor_groups where order_id=$1 and vendor_id=$2',[mixed.order_id,vendor])).rows[0].id;
    await role('admin',c=>rpc(c,'fn_update_group_status',[mg,'cancelled','Part']));const mstock=(await db.query('select stock from public.variants where id=$1',[variant])).rows[0].stock;
    await role('admin',c=>rpc(c,'fn_cancel_order_admin',[mixed.order_id,'Remainder']));assert.equal((await db.query('select stock from public.variants where id=$1',[variant])).rows[0].stock,mstock);
    const w=randomUUID();await db.query("insert into public.withdrawal_requests(id,vendor_id,amount_piastres,method,requested_by) values($1,$2,1200,'bank',$3)",[w,vendor,users.seller]);
    const result=await race([['admin',c=>rpc(c,'fn_admin_withdrawal_decision',[w,'approve',null])],['seller',c=>rpc(c,'fn_cancel_withdrawal',[w,'Cancel'])]]);assert.equal(result.filter(r=>r.ok).length,1);
    const status=(await db.query('select status from public.withdrawal_requests where id=$1',[w])).rows[0].status;
    const refunds=(await db.query("select count(*)::int n from public.wallet_transactions where reference=$1 and type='withdrawal_refund'",[`withdrawal:${w}`])).rows[0].n;assert.equal(refunds,status==='cancelled'?1:0);
    await refused(()=>role('other',c=>rpc(c,'fn_admin_withdrawal_decision',[w,'approve',null])));
  });
  await test('H-09 purchase between editor load/save: stale seller/admin writes refused; fresh save and owner adjustment succeed',async()=>{
    let stock=(await db.query('select stock from public.variants where id=$1',[variant])).rows[0].stock;
    const payload=(base,next=base)=>JSON.stringify([{price_piastres:10000,images:[],sizes:[{stock:next,original_stock:base}]}]);
    assert.ok((await role('seller',c=>rpc(c,'fn_save_children',[product,payload(stock)]))).children);
    await db.query("update public.products set status='approved' where id=$1",[product]);assert.equal((await order()).ok,true);
    await refused(()=>role('seller',c=>rpc(c,'fn_save_children',[product,payload(stock)])));await refused(()=>role('admin',c=>rpc(c,'fn_save_children',[product,payload(stock)])));
    assert.equal((await db.query('select stock from public.variants where id=$1',[variant])).rows[0].stock,stock-1);
    await refused(()=>role('other',c=>rpc(c,'fn_save_children',[product,payload(stock-1)])));
    assert.ok((await role('seller',c=>rpc(c,'fn_save_children',[product,payload(stock-1,stock+2)]))).children);
    assert.equal((await db.query('select stock from public.variants where id=$1',[variant])).rows[0].stock,stock+2);
    assert.ok((await role('admin',c=>rpc(c,'fn_save_children',[product,payload(stock+2)]))).children);
    await db.query("update public.products set status='approved' where id=$1",[product]);
  });
  await test('H-10 variant expired/future/active windows: buyer and guest quotes equal SQL order totals; unavailable variant excluded',async()=>{
    for(const [start,end,expected] of [[-2,-1,10000],[1,2,10000],[-1,1,7000]]){
      await db.query("update public.products set sale_starts_at=now()-interval '5 days',sale_ends_at=now()+interval '5 days' where id=$1",[product]);
      await db.query("update public.variants set sale_price_piastres=7000,sale_starts_at=now()+$2*interval '1 day',sale_ends_at=now()+$3*interval '1 day' where id=$1",[variant,start,end]);
      await cart();const q=await role('buyer',c=>loadCheckoutQuote(sqlClient(c),users.buyer,{governorateId:1,areaId:1}));assert.equal(q.lines[0].unit_piastres,expected);
      const guest=await role('anon',c=>priceCouponLines(sqlClient(c),[{variant_id:variant,product_id:product,qty:1}]));assert.equal(guest[0].unit_price_piastres,expected);
      const created=await order();assert.equal(created.ok,true,JSON.stringify(created));assert.equal((await db.query('select total_piastres from public.orders where id=$1',[created.order_id])).rows[0].total_piastres,q.totals.total_piastres);
    }
    await db.query('update public.variants set is_active=false where id=$1',[variant]);assert.equal((await role('anon',c=>priceCouponLines(sqlClient(c),[{variant_id:variant,product_id:product,qty:1}]))).length,0);
    await db.query('update public.variants set is_active=true,sale_price_piastres=null,sale_starts_at=null,sale_ends_at=null where id=$1',[variant]);
  });
  await test('M-01 real-role tag ordering returns catalogue; deleted tag excluded',async()=>{
    const {loadWizardTags}=await tsImport('../app/features/products/wizard-loader.server.ts',import.meta.url);
    const tags=await role('seller',c=>loadWizardTags(sqlClient(c)));assert.equal(tags.length,1);
    await db.query('update public.tags set deleted_at=now() where id=$1',[id(22)]);
    assert.equal((await role('seller',c=>loadWizardTags(sqlClient(c)))).length,0);
  });
  await test('M-02 atomic default/save: own success; foreign/stale/invalid writes preserve prior default; concurrent invariant',async()=>{
    const data=JSON.stringify({full_name:'Buyer',phone:'+201012345678',phone_alternate:'+201112345678',governorate_id:1,area_id:1,address1:'Local'});
    const a=await role('buyer',c=>rpc(c,'fn_save_address',[null,data,true])),b=await role('buyer',c=>rpc(c,'fn_save_address',[null,data,false]));assert.equal(a.ok,true);assert.equal(b.ok,true);
    await refused(()=>role('buyer',c=>rpc(c,'fn_save_address',[randomUUID(),null,true])));await refused(()=>role('other',c=>rpc(c,'fn_save_address',[a.id,null,true])));
    await refused(()=>role('buyer',c=>rpc(c,'fn_save_address',[null,'{}',true])));assert.equal((await db.query('select id from public.user_addresses where user_id=$1 and is_default',[users.buyer])).rows[0].id,a.id);
    await race([['buyer',c=>rpc(c,'fn_save_address',[a.id,null,true])],['buyer',c=>rpc(c,'fn_save_address',[b.id,null,true])]]);
    assert.equal((await db.query('select count(*)::int n from public.user_addresses where user_id=$1 and is_default',[users.buyer])).rows[0].n,1);
    await refused(()=>role('blocked',c=>rpc(c,'fn_save_address',[null,data,true])));
  });
  await test('M-03 server reports: earned live period ledger only, 30 daily points, all-row withdrawal totals; non-admin denied',async()=>{
    const created=await order();const g=(await db.query('select id from public.order_vendor_groups where order_id=$1',[created.order_id])).rows[0].id;
    await role('admin',c=>rpc(c,'fn_update_group_status',[g,'delivered','Delivered']));
    let report=await role('admin',c=>rpc(c,'fn_admin_financial_report',[30]));assert.equal(report.daily.length,30);const earned=report.cards.commission;assert.ok(earned>0);
    await db.query("insert into public.wallet_transactions(vendor_id,type,amount_piastres,reference,reason,order_id,group_id) values($1,'commission',-777,'old-report','Old',$2,$3)",[vendor,created.order_id,g]);
    await db.query("update public.wallet_transactions set created_at=now()-interval '100 days' where reference='old-report'");
    report=await role('admin',c=>rpc(c,'fn_admin_financial_report',[30]));assert.equal(report.cards.commission,earned);
    await db.query("update public.orders set payment_mode='test' where id=$1",[created.order_id]);assert.equal((await role('admin',c=>rpc(c,'fn_admin_financial_report',[30]))).cards.commission,0);
    await db.query("update public.orders set payment_mode='live',payment_status='refunded' where id=$1",[created.order_id]);assert.equal((await role('admin',c=>rpc(c,'fn_admin_financial_report',[30]))).cards.commission,0);
    const totals=await role('admin',c=>rpc(c,'fn_admin_withdrawal_totals'));assert.ok(totals.cancelled>=1);
    await db.query("insert into public.withdrawal_requests(vendor_id,amount_piastres,method,requested_by) select $1,1,'bank',$2 from generate_series(1,1100)",[vendor,users.seller]);
    const allRows=await role('admin',c=>rpc(c,'fn_admin_withdrawal_totals'));assert.equal(allRows.pending,totals.pending+1100);assert.equal(allRows.pendingSum,totals.pendingSum+1100);
    for(const who of ['buyer','seller','moderator','blocked'])for(const fn of ['fn_admin_financial_report','fn_admin_withdrawal_totals'])await refused(()=>role(who,c=>rpc(c,fn)));
  });
  await test('M-04 leases: service success, backoff, stale reclaim, old-token rejection and five-attempt bound; user claim denied',async()=>{
    await db.query("update public.notifications set email_status='off',emailed_at=null");
    const n=randomUUID();await db.query("insert into public.notifications(id,user_id,type) values($1,$2,'audit.retry')",[n,users.buyer]);
    const claim=async()=>role('service',c=>rpc(c,'fn_claim_notification_emails',[40]));
    let rows=await claim();assert.equal(rows.length,1);const old=rows[0].email_claim;assert.equal((await claim()).length,0);
    assert.equal(await role('service',c=>rpc(c,'fn_finish_notification_email',[n,old,'failed'])),true);assert.equal((await claim()).length,0);
    for(let attempt=2;attempt<=5;attempt++){
      await db.query("update public.notifications set email_next_attempt_at=now()-interval '1 second' where id=$1",[n]);rows=await claim();assert.equal(rows.length,1);assert.equal(rows[0].email_attempts,attempt);
      if(attempt===2){await db.query("update public.notifications set email_claimed_at=now()-interval '6 minutes' where id=$1",[n]);const stale=rows[0].email_claim;rows=await claim();assert.equal(rows.length,1);assert.equal(rows[0].email_attempts,3);assert.equal(await role('service',c=>rpc(c,'fn_finish_notification_email',[n,stale,'sent'])),false);attempt++;}
      await role('service',c=>rpc(c,'fn_finish_notification_email',[n,rows[0].email_claim,'failed']));
    }
    await db.query("update public.notifications set email_next_attempt_at=now()-interval '1 day' where id=$1",[n]);assert.equal((await claim()).length,0);
    const success=randomUUID();await db.query("insert into public.notifications(id,user_id,type) values($1,$2,'audit.success')",[success,users.buyer]);rows=await claim();assert.equal(rows.length,1);assert.equal(await role('service',c=>rpc(c,'fn_finish_notification_email',[success,rows[0].email_claim,'sent'])),true);assert.ok((await db.query('select emailed_at from public.notifications where id=$1',[success])).rows[0].emailed_at);
    for(const who of ['buyer','other','anon'])await refused(()=>role(who,c=>rpc(c,'fn_claim_notification_emails',[40])));
  });
  console.log(`DB audit scenarios: ${passed} passed, 0 failed`);
}
