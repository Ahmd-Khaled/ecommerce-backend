/* Regenerate after `npm run build`. Reads source registrations and compiled Zod schemas;
 * never starts the application, connects to a database, or reads config/.env.dev. */
const fs = require('node:fs');
const path = require('node:path');
const { z } = require('zod');
const root = path.resolve(__dirname, '../..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const load = p => require(path.join(root, 'dist', p));
const mods = fs.readdirSync(path.join(root, 'src/Modules'));
const validations = Object.fromEntries(mods.map(m => [m, load(`Modules/${m}/${m}.validation.js`)]));
const policies = load('Utils/storage/upload.policies.js');
const clone = x => JSON.parse(JSON.stringify(x));
const S = { type: 'string' }, N = { type: 'number' }, I = { type: 'integer' }, B = { type: 'boolean' };
const ID = { type: 'string', pattern: '^[a-fA-F0-9]{24}$' }, D = { type: 'string', format: 'date-time' };
const arr = items => ({ type: 'array', items });
const obj = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
const nullable = s => ({ anyOf: [s, { type: 'null' }] });
const ref = name => ({ $ref: '#/components/schemas/' + name });
const fields = (names, schema = S) => Object.fromEntries(names.split(' ').map(n => [n, schema]));
const schemas = {};
const pagination = obj(fields('page limit total totalPages', I));
const fullPagination = obj({ ...pagination.properties, ...fields('hasNextPage hasPreviousPage', B) });
const money = { currency: S, currencyExponent: I };
schemas.Address = obj({ _id: ID, ...fields('label fullName phone country city street building apartment'), isDefault: B });
schemas.Admin = obj({ id: ID, ...fields('firstName lastName email status'), role: { enum: ['admin', 'super-admin'], type: 'string' }, createdAt: D, updatedAt: D });
schemas.Customer = obj({ id: ID, ...fields('firstName lastName email status'), role: { enum: ['user', 'guest'], type: 'string' }, confirmedAt: D, createdAt: D, updatedAt: D });
schemas.Profile = obj({ id: ID, ...fields('firstName lastName username email phone gender avatar role'), address: arr(ref('Address')), confirmedAt: D, createdAt: D, updatedAt: D });
schemas.Category = obj({ _id: ID, ...fields('name slug description image'), parent: nullable(ID), isActive: B, sortOrder: I, createdBy: ID, createdAt: D, updatedAt: D, productCount: I, totalProductCount: I });
schemas.CategoryTree = obj({ ...Object.fromEntries(Object.entries(schemas.Category.properties).filter(([k]) => !['createdBy', 'createdAt', 'updatedAt'].includes(k))), children: arr(ref('CategoryTree')) });
schemas.Product = obj({ _id: ID, id: ID, ...fields('name slug description sku'), ...fields('price compareAtPrice ratingsAverage', N), ...fields('stock ratingsCount', I), images: arr(S), category: ID, isActive: B, createdBy: ID, createdAt: D, updatedAt: D, isFavorited: B });
schemas.Product.properties.isFavorited.description = 'Present on customer-authenticated list and ID/slug detail responses; category listing does not add this field.';
schemas.HomeProduct = obj(Object.fromEntries(Object.entries({ ...schemas.Product.properties, savings: N, discountPercentage: N, unitsSold: I }).filter(([k]) => !['id', 'description', 'sku', 'isActive', 'createdBy', 'updatedAt', 'ratingsCount', 'ratingsAverage', 'isFavorited'].includes(k))));
schemas.Banner = obj({ _id: ID, ...fields('image language view title altText'), linkUrl: nullable(S), sortOrder: I, isActive: B, startsAt: nullable(D), endsAt: nullable(D), createdBy: ID, createdAt: D, updatedAt: D, __v: I });
schemas.PublicBanner = obj(Object.fromEntries(Object.entries(schemas.Banner.properties).filter(([k]) => !['createdBy', 'updatedAt', '__v'].includes(k))));
schemas.Cart = obj({ items: arr(obj({ product: obj(Object.fromEntries(Object.entries(schemas.Product.properties).filter(([k]) => ['_id','name','slug','price','images','stock','isActive'].includes(k)))), quantity: I, available: B, unitPriceMinor: I, subtotalMinor: I, subtotal: N })), ...money, totalItems: I, subtotal: N, subtotalMinor: I, version: I });
schemas.Cart.properties.items.items.description = 'Unavailable products contain only product._id; unitPriceMinor is absent and both subtotals are zero.';
const commonOrder = { _id: ID, user: ID, status: { type: 'string', enum: load('DB/models/order/order.model.js').orderStatuses }, paymentStatus: S, createdAt: D, updatedAt: D };
const modernOrder = { ...commonOrder, schemaVersion: { const: 2 }, ...money, items: arr(obj({ product: ID, name: S, sku: S, quantity: I, unitPriceMinor: I, lineTotalMinor: I })), ...fields('subtotalMinor shippingMinor discountMinor taxMinor grandTotalMinor', I) };
schemas.LegacyOrder = obj({ ...commonOrder, schemaVersion: { const: 1 }, legacy: { const: true }, currency: { type: 'null' }, total: N, shippingAddress: { type: 'null' }, items: arr(obj({ product: ID, quantity: I, unitPrice: N, name: { type: 'null' }, sku: { type: 'null' } })) });
schemas.OrderSummary = { anyOf: [obj(modernOrder), ref('LegacyOrder')] };
schemas.Order = { anyOf: [obj({ ...modernOrder, shippingAddress: obj(fields('fullName phone country city street building apartment')), statusHistory: arr(obj({ status: S, actor: ID, at: D, reason: S })), cancelledAt: D, cancelledBy: ID, cancellationReason: S, stockRestoredAt: D }), ref('LegacyOrder')] };
schemas.Payment = obj({ orderId: ID, status: S, amountMinor: I, currency: S, checkoutUrl: nullable(S), paidAt: nullable(D) });
schemas.Review = obj({ id: ID, productId: ID, rating: I, text: S, state: { type: 'string', enum: ['pending','published','hidden','removed'] }, createdAt: D, updatedAt: D });
schemas.PublicReview = obj({ id: ID, rating: I, text: S, createdAt: D, reviewer: obj({ firstName: S, avatar: S }) });
schemas.AdminReview = obj({ ...schemas.Review.properties, user: nullable(obj(fields('firstName lastName email avatar'))), product: nullable(obj({ name: S, slug: S, isActive: B })), moderationHistory: arr(obj({ actorId: ID, actorRole: S, from: S, to: S, at: D, reason: S })) });
schemas.SystemLog = obj({ logId: { type:'string', format:'uuid' }, schemaVersion: I, occurredAt: D, ...fields('requestId service environment kind action level outcome'), actor: obj(fields('type id identityModel role')), error: obj({ code: S }), http: obj({ method:S, route:S, statusCode:I, durationMs:N, completed:B }) });
schemas.Error = obj({ success: { const:false }, message:S, stack: { ...S, description:'Only included when MODE=DEV.' }, cause: { description:'Only included when MODE=DEV; shape depends on the originating validator/error.' } }, ['success','message']);
schemas.RateLimitError = obj({ status:{const:false}, message:S }, ['status','message']);
schemas.SystemLogError = obj({ success:{const:false}, code:S, message:S }, ['success','code','message']);

// Balanced source scanning avoids matching commented route examples.
function stripComments(s) { return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); }
function balanced(s, start) {
  let depth=0, quote=null;
  for(let i=start;i<s.length;i++) { const c=s[i]; if(quote) { if(c==='\\') i++; else if(c===quote) quote=null; continue; } if("'\"`".includes(c)) {quote=c;continue;} if(c==='(') depth++; if(c===')' && --depth===0) return s.slice(start+1,i); }
  throw Error('Unbalanced source');
}
function registrations(file) {
  const source=stripComments(read(file)); const result=[];
  const re=/\b(\w+)\.(get|post|put|patch|delete|use)\s*\(/g; let m;
  while((m=re.exec(source))) { const args=balanced(source,re.lastIndex-1); result.push({ router:m[1], method:m[2], args, offset:m.index, file }); re.lastIndex += args.length+1; }
  return result;
}
const mounts = { address:'/api/v1/addresses', admin:'/api/v1/admin', auth:'/api/v1/auth', banner:'/api/v1/banners', cart:'/api/v1/cart', category:'/api/v1/categories', dashboard:'/api/v1/dashboard', home:'/api/v1/home', order:'/api/v1/orders', payment:'/api/v1/payments', product:'/api/v1/products', 'system-log':'/api/v1/admin/system-logs', user:'/api/v1/users', wishlist:'/api/v1/wishlist' };
const titles = { address:'Addresses', admin:'Admin', auth:'Authentication', banner:'Banners', cart:'Cart', category:'Categories', dashboard:'Dashboard', home:'Home', order:'Orders', payment:'Payments', product:'Products', review:'Reviews', 'system-log':'System Logs', user:'Customers', wishlist:'Wishlist', media:'Media', test:'Diagnostics' };
const endpoints=[];
for(const mod of mods) {
  const file=`src/Modules/${mod}/${mod}.routes.ts`; if(!fs.existsSync(path.join(root,file))) continue;
  const regs=registrations(file); const global={};
  for(const reg of regs) {
    const prefix=mod==='review' ? reg.router==='adminReviewRouter'?'/api/v1/admin/reviews':'/api/v1/products' : mounts[mod];
    if(reg.method==='use') { if(!/^\s*['"]/.test(reg.args)) global[reg.router]=(global[reg.router]||'')+' '+reg.args; continue; }
    const relative=reg.args.match(/^\s*['"]([^'"]*)['"]/)[1];
    const handler=[...reg.args.matchAll(/(?:\w+Controller|controller)\.(\w+)/g)].at(-1)?.[1];
    if(!handler) throw Error('No handler: '+reg.args);
    const middleware=(global[reg.router]||'')+' '+reg.args;
    let auth = /adminAuthentication|userManagement/.test(middleware)?'admin': /authentication|\bcustomer\b|paymentCustomer/.test(middleware)?'customer':'public';
    if(mod==='order') auth=reg.args.includes(', admin,')?'admin':'customer';
    if(/optionalCustomer/.test(middleware)) auth=reg.args.includes('optionalAdmin')?'optionalBoth':'optionalCustomer';
    const roles= /SUPER_ADMIN/.test(middleware)?['super-admin']:auth==='admin'?['admin','super-admin']:auth==='customer'?(/RoleEnum.USER|\bcustomer\b|paymentCustomer/.test(middleware)?['user']:['user','guest']):[];
    endpoints.push({ mod, file, method:reg.method, path:prefix+(relative==='/'?'':relative), relative, handler, auth, roles, args:reg.args });
    if(mod==='user') endpoints.push({ ...endpoints.at(-1), path:'/api/v1/admin/users'+(relative==='/'?'':relative), alias:true });
  }
}
endpoints.push({mod:'media',file:'src/Utils/storage/storage.service.ts',method:'get',path:'/media/:module/:ownerId/:folder/:filename',handler:'serveImage',auth:'public',roles:[],args:''});
endpoints.push({mod:'test',file:'src/app.controller.ts',method:'get',path:'/test',handler:'test',auth:'public',roles:[],args:''});

function routeSchemas(e) {
  const context={...validations[e.mod]}; let result={};
  for(const m of e.args.matchAll(/\bvalidations\s*\(/g)) { const expr=balanced(e.args,m.index+m[0].length-1); Object.assign(result,Function(...Object.keys(context),`return (${expr})`)(...Object.values(context))); }
  const upload=e.args.match(/uploadRoute\s*\(/);
  if(upload) { const args=balanced(e.args,upload.index+upload[0].length-1); const policyName=args.match(/^\s*(\w+)/)[1]; e.policy=policies[policyName]; const expr=args.slice(args.indexOf(',')+1).replace(/,\s*(?:\w+Controller|controller)\.\w+\s*,?\s*$/,''); Object.assign(result,Function(...Object.keys(context),`return (${expr})`)(...Object.values(context))); }
  const v=validations[e.mod], h=e.handler;
  if(e.mod==='admin') {
    if(h==='login') result.body=validations.auth.loginSchema.body;
    if(h==='changePassword') result.body=validations.auth.changePasswordSchema.body;
    if(h==='updateProfile') result.body=v.adminProfileSchema;
    if(h==='list') result.query=v.adminListSchema;
    if(h==='create') result.body=v.createAdminSchema;
    if(h==='update') result.body=v.updateAdminSchema;
    if(['details','update','remove'].includes(h)) result.params=v.accountIdSchema;
  }
  if(e.mod==='user') { if(h==='list') result.query=v.userListSchema; if(h==='create') result.body=v.createUserSchema; if(h==='update') result.body=v.updateUserSchema; if(['details','update','remove'].includes(h)) result.params=validations.admin.accountIdSchema; }
  if(e.mod==='order') { if(h==='checkout') result.body=v.checkoutSchema; if(h==='cancel') result.body=v.cancelSchema; if(h==='transition') result.body=v.transitionSchema; if(h==='list') result.query=v.orderListSchema; if(h==='adminList') result.query=v.adminOrderListSchema; if(e.path.includes(':orderId')) result.params=v.orderIdSchema; }
  if(e.mod==='payment' && h!=='webhook') result[h==='checkout'?'body':'params']=v.paymentInput;
  if(e.mod==='system-log') { if(h==='list') result.query=v.systemLogQuerySchema; if(h==='statistics') result.query=v.systemLogStatisticsSchema; if(h==='details') result.params=v.systemLogIdSchema; }
  return result;
}
function jsonSchema(s) {
  const result=z.toJSONSchema(s,{io:'input',unrepresentable:'any'}); delete result.$schema;
  function fix(n) { if(!n||typeof n!=='object')return; if(n.type==='string'&&typeof n.default==='number')n.default=String(n.default); for(const [k,v] of Object.entries(n.properties||{})) if(/(?:Id|^id$|^category$|^user$)/.test(k)&&v.type==='string'&&!v.pattern)v.pattern=ID.pattern; Object.values(n).forEach(v=>{if(Array.isArray(v))v.forEach(fix);else if(v&&typeof v==='object')fix(v);}); }
  fix(result); return result;
}
const values={ firstName:'Ahmed',lastName:'Hassan',fullName:'Ahmed Hassan',email:'ahmed.hassan@example.com',password:'ShopperPass123!',confirmPassword:'ShopperPass123!',currentPassword:'ShopperPass123!',newPassword:'UpdatedPass456!',otp:'123456',idToken:'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJleGFtcGxlIn0.signature',name:'Wireless Headphones',slug:'wireless-headphones',sku:'AUDIO-WH-001',description:'Comfortable wireless headphones with clear sound and long battery life.',price:1299,compareAtPrice:1599,stock:25,quantity:1,phone:'+201012345678',country:'Egypt',city:'Cairo',street:'12 El Tahrir Street',building:'12',apartment:'4',label:'Home',text:'Comfortable fit and clear sound.',reason:'Customer requested cancellation',title:'Summer collection',altText:'Headphones from the summer collection',linkUrl:'/products',search:'headphones',currency:'EGP',unitPriceMinor:129900,version:1,from:'2026-12-01T00:00:00.000Z',to:'2026-12-10T00:00:00.000Z',startsAt:'2026-12-01T00:00:00.000Z',endsAt:'2026-12-31T00:00:00.000Z',image:'https://example.com/images/headphones.webp',avatar:'https://example.com/images/avatar.webp',module:'products',folder:'images',filename:'550e8400-e29b-41d4-a716-446655440000.webp',logId:'550e8400-e29b-41d4-a716-446655440000',requestId:'550e8400-e29b-41d4-a716-446655440000',minPrice:100,maxPrice:2000,rating:5 };
const oid='507f1f77bcf86cd799439011';
Object.assign(values,{username:'Ahmed Hassan',page:1,limit:20,statusCode:'200',minDurationMs:'250',slowThresholdMs:'1000',route:'/api/v1/products/list'});
function example(s,key='',depth=0) {
  if(depth>20)return null;
  if(s.$ref)return example(schemas[s.$ref.split('/').at(-1)],key,depth+1);
  if(s.const!==undefined)return s.const;
  if(s.anyOf||s.oneOf)return example((s.anyOf||s.oneOf).find(x=>x.type!=='null')||{},key,depth+1);
  if(s.type==='object'||s.properties) { const o={}; for(const [k,v] of Object.entries(s.properties||{})) { if(['children','stack','cause','username','__v','moderationHistory'].includes(k))continue; o[k]=example(v,k,depth+1); } return o; }
  if(s.type==='array')return [example(s.items||{},key==='images'?'image':key,depth+1)];
  if(s.enum)return s.enum[0];
  if(s.default!==undefined)return s.default;
  if(values[key]!==undefined)return s.type==='string'?String(values[key]):['integer','number'].includes(s.type)?Number(values[key]):values[key];
  if(s.type==='null')return null;
  if(s.type==='boolean')return true;
  if(['number','integer'].includes(s.type))return Math.max(s.minimum||0,1);
  if(s.format==='date-time')return '2026-12-10T12:00:00.000Z';
  if(s.format==='uuid')return values.logId;
  if(/Id$|^_?id$|^category$|^parent$|^user$|^product$|^createdBy$|^actor$|^cancelledBy$/.test(key))return oid;
  if(/Token$/.test(key))return key==='adminRefreshToken'?'admin a.b.c':key==='refreshToken'?'user a.b.c':'a.b.c';
  if(key==='after'||key==='nextCursor')return Buffer.from('2026-12-10T12:00:00.000Z|'+oid).toString('base64url');
  if(s.format==='uri')return 'https://example.com/images/headphones.webp';
  return 'example';
}
function bodyExample(e,s) {
  let ex=example(s);
  if(ex.newPassword&&ex.confirmPassword)ex.confirmPassword=ex.newPassword;
  if(e.mod==='category') {if(ex.name)ex.name='Electronics';if(ex.slug)ex.slug='electronics';}
  if(e.handler==='transition'){ex.expectedStatus='placed';ex.status='processing';}
  if(e.mod==='auth'&&e.handler==='updateProfile')delete ex.avatar;
  return ex;
}

function dataSchema(e) {
  const h=e.handler,m=e.mod;
  if(m==='address')return ['listAddresses','deleteAddress'].includes(h)?arr(ref('Address')):ref('Address');
  if(m==='cart')return ref('Cart');
  if(m==='product')return /Products|ProductsByCategory/.test(h)?obj({products:arr(ref('Product')),pagination:fullPagination}):obj({product:ref('Product')});
  if(m==='category') {
    if(h==='getCategoryTree')return obj({categories:arr(ref('CategoryTree'))});
    if(h==='getCategoryTreeById')return obj({category:ref('CategoryTree')});
    if(h==='getCategories')return obj({categories:arr(ref('Category'))});
    if(['getPublicCategories','getActiveCategories','getRootCategories','getChildCategories'].includes(h))return obj({categories:arr(ref('Category')),pagination});
    if(['createCategory','updateCategory'].includes(h))return obj({category:obj(Object.fromEntries(Object.entries(schemas.Category.properties).filter(([k])=>!['productCount','totalProductCount'].includes(k))))});
    return obj({category:ref('Category')});
  }
  if(m==='banner')return /List$/.test(h)?obj({banners:arr(h==='publicList'?ref('PublicBanner'):obj(Object.fromEntries(Object.entries(schemas.Banner.properties).filter(([k])=>k!=='__v')))),pagination:fullPagination}):obj({banner:ref('Banner')});
  if(m==='wishlist')return h==='list'?obj({items:arr(obj(Object.fromEntries(Object.entries(schemas.Product.properties).filter(([k])=>!['id','sku','createdBy'].includes(k))))),pagination:obj({limit:I,hasNextPage:B,nextCursor:nullable(S)})}):obj({isFavorited:B});
  if(m==='order')return /List$|^list$/.test(h)?obj({orders:arr(ref('OrderSummary')),pagination}):ref('Order');
  if(m==='payment')return ref('Payment');
  if(m==='user'||m==='admin'){const name=m==='admin'?'Admin':'Customer';return h==='list'?obj({[m==='admin'?'admins':'users']:arr(ref(name)),pagination}):ref(name);}
  if(m==='review') {
    if(/Settings$/.test(h))return obj({autoApproveReviews:B});
    if(['withdraw','moderate','restore'].includes(h))return obj({id:ID,state:S});
    if(['create','edit'].includes(h))return obj({id:ID,rating:I,text:S,state:S,[h==='create'?'createdAt':'updatedAt']:D});
    return obj({reviews:arr(ref(h==='publicList'?'PublicReview':h==='adminList'?'AdminReview':'Review')), ...(h==='publicList'?{rating:obj({average:N,count:I})}:{}),nextCursor:nullable(S)});
  }
  if(m==='system-log') {
    if(h==='details')return ref('SystemLog');
    if(h==='list')return obj({items:arr(ref('SystemLog')),pageInfo:obj({hasNextPage:B,nextCursor:nullable(S)})});
    return obj({from:D,to:D,slowThresholdMs:I,...fields('totalRequests successfulRequests failedRequests completedRequests abortedRequests deniedRequests slowRequests clientErrorRequests serverErrorRequests',I),...fields('averageDurationMs maxDurationMs p50DurationMs p95DurationMs p99DurationMs',N)});
  }
  if(m==='home')return h==='products'?obj({products:arr(ref('HomeProduct')),...money,pagination:fullPagination}):obj({language:S,view:S,...money,banners:arr(ref('PublicBanner')),categories:arr(ref('Category')),latestProducts:arr(ref('HomeProduct')),bestOffers:arr(ref('HomeProduct')),bestDeal:nullable(ref('HomeProduct')),bestSellers:arr(ref('HomeProduct'))});
  if(m==='dashboard') {
    const reporting=obj({basis:S,timezone:S,refundsTracked:B,limitation:S}),period=obj({from:D,to:D});
    const sales=arr(obj({...money,period:S,paidOrders:I,paidSalesMinor:I,averageOrderValueMinor:I}));
    if(h==='sales')return obj({period,groupBy:S,series:sales,reporting});
    if(h==='topProducts')return obj({products:arr(obj({productId:ID,...money,unitsSold:I,orderCount:I,name:S,sku:S,lineSalesMinor:I})),pagination:fullPagination,period,reporting,lineSalesBasis:S});
    return obj({totals:obj({customers:I,categories:I,products:obj(fields('total active lowStock outOfStock',I))}),periodOrders:obj({total:I,byStatus:{type:'object',additionalProperties:I}}),recentOrders:arr(ref('OrderSummary')),latestProducts:arr(obj(Object.fromEntries(Object.entries(schemas.Product.properties).filter(([k])=>['_id','name','slug','price','stock','isActive','images','createdAt'].includes(k))))),lowStockProducts:arr(obj({_id:ID,name:S,sku:S,stock:I,isActive:B})),period,paidSales:sales,lowStockThreshold:I,catalogCurrency:obj(money),reporting});
  }
  throw Error('No data schema '+m+' '+h);
}
function successSchema(e) {
  const m=e.mod,h=e.handler;
  if(m==='test')return obj({status:{const:true},message:{const:'Hello World'}},['status','message']);
  if(m==='payment'&&h==='webhook')return obj({received:{const:true}},['received']);
  let p={success:{const:true}};
  if(m==='auth') {
    p.message=S;
    if(['login','googleLogin','refreshToken'].includes(h)){p.tokens=obj({accessToken:S,tokenType:{const:'user'}},['accessToken','tokenType']); if(h!=='refreshToken')p.user=obj({id:ID,...fields('firstName lastName username email role')});}
    if(['getProfile','updateProfile'].includes(h))p.user=ref('Profile');
    if(h==='testRevoke')p.data=obj({jti:S,expiresAt:D});
    return obj(p,Object.keys(p));
  }
  if(m==='admin'&&['login','refresh','profile','updateProfile','logout','logoutAll','changePassword'].includes(h)) {
    if(['login','refresh'].includes(h))p.tokens=obj({accessToken:S,tokenType:{const:'admin'}},['accessToken','tokenType']);
    if(['login','profile','updateProfile'].includes(h))p.admin=ref('Admin');
    if(['logout','changePassword'].includes(h))p.message=S;
    return obj(p,Object.keys(p));
  }
  if(['address','cart','product','category','banner','home','dashboard'].includes(m)||(m==='wishlist'&&h!=='state'))p.message=S;
  if(!((m==='product'&&h==='deleteProduct')||(m==='category'&&h==='deleteCategory')||(m==='banner'&&h==='delete')))p.data=dataSchema(e);
  if(m==='order'&&h==='checkout')p.replayed=B;
  return obj(p,Object.keys(p));
}

function successExample(e, schema, code) {
  const out=example(schema),m=e.mod,h=e.handler;
  if(out.message!==undefined && m!=='test') {
    const file=`Modules/${m}/${m}.controller.js`;
    const controller=Object.values(load(file)).find(v=>v&&typeof v[h]==='function');
    const method=controller?.[h].toString()||'';
    out.message=method.match(/message:\s*['"]([^'"]+)['"]/)?.[1]||'Data retrieved successfully';
    if(m==='auth') {
      const service=load('Modules/auth/auth.service.js').authService;
      const text=service[h]?.toString()||'';
      out.message=text.match(/message:\s*['"]([^'"]+)['"]/)?.[1]||out.message;
      if(h==='forgotPassword')out.message=read('src/Modules/auth/auth.service.ts').match(/const FORGOT_PASSWORD_RESPONSE\s*=\s*'([^']+)'/)[1];
    }
    if(m==='product'&&h==='deleteProduct')out.message='Product archived successfully';
    if(m==='banner'&&['create','update','delete'].includes(h))out.message=({create:'Banner created successfully',update:'Banner updated successfully',delete:'Banner deleted successfully'})[h];
    if(m==='wishlist'&&h==='add')out.message=code===201?'Favorite added successfully':'Favorite already exists';
  }
  if(m==='order'&&out.data){if(h==='checkout')out.replayed=code===200;const orders=out.data.orders||[out.data];for(const order of orders){for(const key of ['cancelledAt','cancelledBy','cancellationReason','stockRestoredAt'])delete order[key];if(order.statusHistory)order.statusHistory=[{status:'placed',actor:oid,at:'2026-12-10T12:00:00.000Z'}];}}
  if(m==='product'&&out.data){const products=out.data.products||[out.data.product];for(const product of products)if(product)delete product.isFavorited;}
  if(m==='wishlist'&&h==='remove')out.data.isFavorited=false;
  if(m==='payment'&&h!=='webhook'){out.data.status='pending';out.data.checkoutUrl='https://checkout.stripe.com/c/pay/cs_test_example';out.data.paidAt=null;}
  if(m==='review'&&['withdraw','moderate','restore'].includes(h))out.data.state=h==='restore'?'hidden':h==='withdraw'?'removed':'published';
  if(m==='review'&&['create','edit'].includes(h))out.data.state='pending';
  if(m==='system-log'&&h==='list'){out.data.pageInfo={hasNextPage:false,nextCursor:null};}
  if(m==='dashboard'&&out.data?.reporting)out.data.reporting={basis:'paid-sales',timezone:'UTC',refundsTracked:false,limitation:'Refunds and returns are not recorded. External refunds cannot be excluded; these figures are not net accounting revenue.'};
  return out;
}

const notes={
  auth:'Customer JWTs use the literal user scheme. Login/Google login/refresh set an HttpOnly refreshToken cookie containing "user <JWT>"; refresh tokens are removed from JSON. Cookie Path=/api/v1/auth, SameSite=Lax, Secure only in production. Logout and password resets/changes clear it. Use the Postman cookie jar.',
  admin:'Admin JWTs use the literal admin scheme. Auth cookies are adminRefreshToken="admin <JWT>", HttpOnly, Path=/api/v1/admin/auth, SameSite=Lax, Secure only in production. Admin CRUD requires super-admin; super-admin targets are protected and self changes must use profile endpoints.',
  user:'Customer account management by admin or super-admin. The same router is registered at /api/v1/users and /api/v1/admin/users. Status changes invalidate tokens; deletion is soft deletion.',
  product:'Public reads return active products. Public list validates customer tokens when supplied, but skips admin tokens; the ID detail route validates admin tokens too. ID lookup still uses getActiveProductById for administrators. Customer list and ID/slug detail add isFavorited; category list currently does not. Product deletion sets isActive=false.',
  category:'Public queries restrict results to visible category hierarchies. productCount counts direct products; totalProductCount includes descendants. Tree responses recursively include children. Deletion is subject to hierarchy/product guards.',
  cart:'Requires role user. Quantities are integers bounded by CART_MAX_QUANTITY (default 100); additions also enforce CART_MAX_ITEMS (default 50) and stock. Read the returned version and unitPriceMinor values before checkout. Decrease removes an item already at quantity 1.',
  order:'Checkout requires Idempotency-Key (16–128 letters, digits, underscore or hyphen), current cart version, addressId, and every cart item with its current unitPriceMinor. Quantities come from the cart. Same key/body replay returns 200; new checkout returns 201. Stale cart, changed prices/stock, or reused key with different body return 409. Legacy order responses preserve major-unit total/unitPrice. List responses omit modern shipping address and status history.',
  payment:'Amounts use minor units. First checkout requires Idempotency-Key; subsequent requests may omit it, or must use the original key. Ownership, placed status, currency, amount and provider session are checked. Webhooks require Stripe-Signature calculated over the exact raw body; use Stripe CLI/provider delivery for a valid request.',
  review:'Customer writes require role user. Creation requires a delivered order containing the product and allows one review per customer/product. Reviews may require moderation. Removed reviews cannot be edited; restoration requires super-admin and restores to hidden. Cursor pagination uses the nextCursor from the prior response.',
  wishlist:'Requires role user. Add is idempotent: 201 when added, 200 when already present. Lists include active products and use pagination.nextCursor. WISHLIST_MAX_ITEMS defaults to 500 and cannot exceed 500.',
  banner:'Public listing requires view and uses Accept-Language (en/ar). Only active banners within schedule appear. Banner image must be uploaded; direct image URLs are rejected. JSON is allowed for updates without image.',
  dashboard:'Admin or super-admin. Default period is the preceding 30 days; maximum range is 366 days. Reporting is paid-sales in UTC, excludes cancelled orders, and does not track refunds. Currency groups remain separate.',
  home:'Public storefront content. Overview requires view; product sections are latest, best-offers, best-sellers. Products must be active, in stock and have a visible category chain. Best sellers are based on paid orders.',
  'system-log':'Super-admin only. Errors are sanitized to success/code/message. Cache-Control=no-store. Defaults to the last 24 hours or retention period, whichever is shorter; dates cannot be future or exceed retention. List cursors are signed, expire after 15 minutes and bind filters. Logging disabled/unavailable returns 503. Statistics requires MongoDB 7+ percentile support.',
  address:'Addresses belong to the authenticated identity (user or guest). First address defaults to default unless specified. Selecting a default clears other defaults; deleting it selects the first remaining address. Delete returns the remaining address array.',
  media:'Public WebP file serving. Valid module/folder pairs: products/images, categories/image, banners/image, users/avatar. Owner ID and filename must match an existing uploaded file still referenced by its owner. Returns binary image/webp with Cache-Control=no-store.',
  test:'Unconditional diagnostic endpoint returning status:true and message:"Hello World".'
};
const spec={openapi:'3.1.0',info:{title:'Ecommerce Backend API',version:'1.0.0',description:'Generated from registered Express routes, Zod validators, controllers, services, repositories and serializers. baseUrl is the server origin (without /api/v1). Customer and admin credentials are custom Authorization schemes, not Bearer. Refresh cookies use the cookie jar. Global errors contain success:false/message, with stack/cause only in MODE=DEV; rate limit middleware instead returns status:false/message. All requests pass transport header checks; malformed Authorization is 400 even on public routes. Browser mutations carrying refresh cookies require a trusted Origin. Express implicitly handles HEAD for GET and CORS preflights; these are not additional explicitly registered operations. See x-manual-review and operation source references.'},servers:[{url:'http://localhost:4000',description:'Local default; replace with your deployment origin'}],tags:Object.values(titles).map(name=>({name})),paths:{},components:{securitySchemes:{AdminAuth:{type:'apiKey',in:'header',name:'Authorization',description:'Full value: admin <JWT>. Roles admin or super-admin as specified by operation.'},CustomerAuth:{type:'apiKey',in:'header',name:'Authorization',description:'Full value: user <accessToken>. Role user; some identity endpoints also accept guest.'},CustomerRefresh:{type:'apiKey',in:'cookie',name:'refreshToken',description:'Cookie value user <refresh JWT>; automatically set by login/refresh.'},AdminRefresh:{type:'apiKey',in:'cookie',name:'adminRefreshToken',description:'Cookie value admin <refresh JWT>; automatically set by admin login/refresh.'},StripeSignature:{type:'apiKey',in:'header',name:'Stripe-Signature',description:'Provider signature for exact raw body; not a JWT.'}},schemas}};
const envValues={baseUrl:'http://localhost:4000',adminToken:'',customerToken:'',productId:oid,categoryId:'507f1f77bcf86cd799439012',orderId:'507f1f77bcf86cd799439013',addressId:'507f1f77bcf86cd799439014',bannerId:'507f1f77bcf86cd799439015',reviewId:'507f1f77bcf86cd799439016',adminId:'507f1f77bcf86cd799439017',customerId:'507f1f77bcf86cd799439018',slug:'wireless-headphones',logId:values.logId,ownerId:oid,module:'products',folder:'images',filename:values.filename,idempotencyKey:'checkout_20261214_0001',paymentIdempotencyKey:'payment_20261214_0001',stripeSignature:'',cursor:'',acceptLanguage:'en'};
const collection={info:{name:'Ecommerce Backend — Complete API',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',description:spec.info.description+'\nImport environment.json, set credentials and existing IDs. Login/refresh requests automatically save access tokens. Never use Bearer auth. Disabled optional query parameters can be enabled as needed. Upload requests default to multipart; choose real local files before sending. Examples are illustrative, not seeded database records.'},item:[]};
const folders={}; const exampleChecks=[];let queryExampleChecks=0;
function requestVariables(value) {
  if(Array.isArray(value))return value.map(requestVariables);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k, /^(productId|categoryId|orderId|addressId|bannerId|reviewId)$/.test(k)?`{{${k}}}`:k==='category'||k==='parent'?'{{categoryId}}':requestVariables(v)]));
  return value;
}
for(const e of endpoints) {
  const section=routeSchemas(e); const input=Object.fromEntries(Object.entries(section).map(([k,s])=>[k,jsonSchema(s)]));
  const op={tags:[titles[e.mod]],summary:e.handler.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase()),operationId:`${e.mod}_${e.handler}_${e.method}${e.alias?'_adminAlias':''}${e.path.endsWith('/status')?'_status':''}`,description:notes[e.mod]+`\n\nHandler: ${e.handler}. Source: ${e.file}.`,'x-source':e.file,'x-roles':e.roles,parameters:[],security:[],responses:{}};
  if(e.auth==='admin')op.security=[{AdminAuth:[]}];
  if(e.auth==='customer')op.security=[{CustomerAuth:[]}];
  if(e.auth.startsWith('optional'))op.security=[{}, {CustomerAuth:[]},...(e.auth==='optionalBoth'?[{AdminAuth:[]}]:[])];
  if(input.cookies) { const name=e.mod==='admin'?'AdminRefresh':'CustomerRefresh';op.security=op.security.length?op.security.map(s=>({...s,[name]:[]})):[{[name]:[]}]; }
  if(e.handler==='webhook')op.security=[{StripeSignature:[]}];
  if(e.handler==='testRevoke')op.description+=' Available only when MODE=DEV and NODE_ENV is not production; otherwise 404.';
  if(input.body||input.query)op.description+=' Strict object schemas reject unknown fields. Cross-field refinements and coercions are additionally enforced by the source validator.';
  if(e.method==='patch'&&input.body&&Object.keys(input.body.properties||{}).length && !(input.body.required||[]).length)op.description+=' Provide at least one update field.';
  if(e.mod==='auth'||e.mod==='admin')op.description+=' Passwords: 8–128 characters, at least one lowercase letter, uppercase letter and digit. Registration/reset confirmation must match the new password. A changed password must differ from the current password.';
  if(e.mod==='auth'&&e.handler==='updateProfile')op.description+=' At most 20 addresses, with at most one default address. phone and gender may be cleared with null; avatar can only be uploaded.';
  if(e.mod==='product')op.description+=' compareAtPrice, when present, must exceed price. minPrice must not exceed maxPrice. Update validation checks comparison price against the resulting stored price.';
  if(e.mod==='banner')op.description+=' endsAt must be after startsAt. linkUrl must be a relative path beginning with a single slash or an HTTP(S) URL without credentials.';
  if(e.mod==='system-log')op.description+=' statusCode and statusGroup are mutually exclusive. Keep the same filters and limit when following a cursor.';
  if(e.mod==='category'&&input.query)op.description+=' page: 1–100000 (default 1); limit: 1–100 (default 20). Both are positive integer strings on the wire.';
  if(e.policy)op.description+=' Upload fields accept JPEG, PNG or WebP, converted to WebP. Do not supply a file and text value for the same field. Multipart numbers/booleans are parsed; structured fields are JSON text. '+e.policy.fields.map(f=>`${f.name}: up to ${f.maxCount} file(s), ${f.maxBytes/1048576} MiB each.`).join(' ');
  const pathKeys=[...e.path.matchAll(/:(\w+)/g)].map(m=>m[1]);
  for(const name of pathKeys)op.parameters.push({name,in:'path',required:true,schema:input.params?.properties?.[name]||(/Id$|^id$/.test(name)?ID:S),example:values[name]||envValues[name]||oid});
  for(const [name,schema]of Object.entries(input.query?.properties||{}))op.parameters.push({name,in:'query',required:(input.query.required||[]).includes(name),schema,example:name==='after'&&e.mod==='system-log'?'eyJ2IjoxfQ.c2lnbmF0dXJl':example(schema,name),description:name==='after'?'Opaque cursor returned by the preceding page; omit for the first page.':`See schema for ${name} constraints and default.`});
  if(section.query){const parameters=op.parameters.filter(p=>p.in==='query');const base=Object.fromEntries(parameters.filter(p=>p.required).map(p=>[p.name,String(p.example)]));for(const p of parameters){const result=section.query.safeParse({...base,[p.name]:String(p.example)});if(!result.success)throw Error(`Invalid query example ${e.path} ${p.name}: ${result.error.message}`);queryExampleChecks++;}}
  op.parameters.push({name:'Accept-Language',in:'header',required:false,schema:{type:'string'},example:'en',description:'en or ar; controls localized messages and public banner language. Default en.'});
  if(e.handler==='checkout')op.parameters.push({name:'Idempotency-Key',in:'header',required:e.mod==='order',schema:{type:'string',pattern:'^[A-Za-z0-9_-]{16,128}$'},example:e.mod==='order'?envValues.idempotencyKey:envValues.paymentIdempotencyKey,description:e.mod==='payment'?'Required for the first payment attempt. Reuse the original key.':'Required; reuse only for an identical checkout retry.'});
  let bodyEx;
  if(input.body) {
    bodyEx=bodyExample(e,input.body); exampleChecks.push({e,schema:section.body,example:bodyEx});
    const content={'application/json':{schema:input.body,example:bodyEx}};
    if(e.policy) {
      const multi=clone(input.body);const multiEx=clone(bodyEx);
      for(const f of e.policy.fields) {multi.properties[f.name]=f.multiple?{type:'array',items:{type:'string',format:'binary'},maxItems:f.maxCount}:{type:'string',format:'binary'};delete multiEx[f.name];}
      for(const key of e.policy.json||[])if(!e.policy.fields.some(f=>f.name===key)&&multi.properties[key])multi.properties[key]={type:'string',description:'JSON-encoded '+key+'; decoded and validated against the application/json schema.'};
      for(const key of e.policy.json||[])if(multiEx[key]!==undefined)multiEx[key]=JSON.stringify(multiEx[key]);
      content['multipart/form-data']={schema:multi,example:multiEx};
      if(e.mod==='banner'&&e.handler==='create')delete content['application/json'];
      if(e.mod==='banner'||e.mod==='auth') {if(content['application/json']) {content['application/json'].schema=clone(input.body);delete content['application/json'].schema.properties[e.mod==='auth'?'avatar':'image'];delete content['application/json'].example[e.mod==='auth'?'avatar':'image'];}}
    }
    op.requestBody={required:!section.body.safeParse(undefined).success,content};
  }
  if(e.handler==='webhook') {bodyEx={id:'evt_example',type:'checkout.session.completed',data:{object:{id:'cs_test_example'}}};op.requestBody={required:true,content:{'application/json':{schema:obj({id:S,type:S,data:obj({object:obj({id:S},['id'])},['object'])},['id','type','data']),example:bodyEx}}};}
  let codes=[200];
  if(['register','createAddress','createProduct','createCategory','create'].includes(e.handler))codes=[201];
  if(e.mod==='order'&&e.handler==='checkout'||e.mod==='wishlist'&&e.handler==='add')codes=[200,201];
  if(['user','admin'].includes(e.mod)&&e.handler==='remove')codes=[204];
  for(const code of codes)op.responses[code]=code===204?{description:'Deleted; no response body.'}:e.mod==='media'?{description:'Referenced WebP file.',content:{'image/webp':{schema:{type:'string',format:'binary'}}}}:{description:code===201?'Created.':codes.length>1?'Idempotent replay / already present.':'Success.',content:{'application/json':{schema:successSchema(e)}}};
  for(const code of codes) {
    const response=op.responses[code],content=response.content?.['application/json'];
    if(content)content.example=successExample(e,content.schema,code);
    response.headers={'Content-Language':{schema:{type:'string',enum:['en','ar']},description:'Negotiated response language.'}};
    if((e.mod==='auth'&&['login','googleLogin','refreshToken','logoutCurrentDevice','logoutAllDevices','changePassword','resetPassword'].includes(e.handler))||(e.mod==='admin'&&['login','refresh','logout','logoutAll','changePassword'].includes(e.handler)))response.headers['Set-Cookie']={schema:S,description:e.mod==='admin'?'Sets or clears adminRefreshToken; HttpOnly; Path=/api/v1/admin/auth; SameSite=Lax; Secure in production.':'Sets or clears refreshToken; HttpOnly; Path=/api/v1/auth; SameSite=Lax; Secure in production.'};
  }
  const errs=new Set([400,500]); if(e.mod!=='test'&&e.handler!=='webhook')errs.add(429);
  if(e.auth!=='public'||input.cookies){errs.add(401);errs.add(403);}
  const serviceFiles=[`src/Modules/${e.mod}/${e.mod}.service.ts`,`src/DB/repository/${e.mod}.repository.ts`,...(e.mod==='auth'?['src/Modules/auth/auth.google.ts']:[]),...(e.mod==='admin'?['src/Modules/admin/admin.auth.service.ts','src/Modules/admin/admin.helpers.ts']:[]),...(e.mod==='payment'?['src/Modules/payment/payment.gateway.ts','src/Modules/payment/payment.config.ts']:[])];
  // Module-level error catalogue is labelled as such, rather than claiming every branch executes for every operation.
  for(const f of serviceFiles)if(fs.existsSync(path.join(root,f))) {const source=read(f);for(const [name,code]of Object.entries({BadRequestException:400,UnauthorizedException:401,ForbiddenException:403,NotFoundException:404,ConflictException:409}))if(source.includes('new '+name))errs.add(code);for(const m of source.matchAll(/new ApplicationException\([^;]*?,\s*(\d{3})\s*\)/g))errs.add(Number(m[1]));}
  if(e.policy)[404,409,413,503].forEach(x=>errs.add(x));
  if(e.handler==='testRevoke')errs.add(404);
  if(e.mod==='media')errs.add(404);
  if(e.mod==='system-log'){errs.clear();[400,401,403,404,429,503].forEach(x=>errs.add(x));}
  const validationMessage=e.mod==='order'?'Invalid order request':e.mod==='payment'?'Invalid payment request':Object.keys(input).length?'Validation Error':'Invalid request headers';
  for(const code of [...errs].sort()) {
    const log=e.mod==='system-log',rate=code===429&&!log;
    const message=({400:validationMessage,401:'Missing Authorization Header',403:'Unauthorized Access',404:'Not found',409:'Resource changed; refresh and retry',413:'Upload request too large',429:'Too many requests. Please try again later.',500:'Something went wrong',502:'Payment provider unavailable',503:'Service unavailable'})[code]||'Request failed';
    const sample=log?{success:false,code:({400:'INVALID_SYSTEM_LOG_QUERY',401:'UNAUTHORIZED',403:'FORBIDDEN',404:'SYSTEM_LOG_NOT_FOUND',429:'RATE_LIMITED',503:'SYSTEM_LOGS_UNAVAILABLE'})[code],message:({400:'Invalid System Logs request',401:'Authentication required',403:'Access denied',404:'System log not found',429:'Too many requests',503:'System Logs temporarily unavailable'})[code]}:{[rate?'status':'success']:false,message};
    op.responses[code]={description:log?'Sanitized system-log error.':code===400?'Validation or transport header error. MODE=DEV may include stack and validator-specific cause.':`${message}. Module/shared middleware error; applicability depends on request and state.`,content:{'application/json':{schema:ref(log?'SystemLogError':rate?'RateLimitError':'Error'),example:sample}}};
    if(code===429&&e.policy)op.responses[code].content['text/plain']={schema:{...S,description:'The multipart-only upload limiter uses the express-rate-limit default text response; the outer module limiter uses JSON.'},example:'Too many requests, please try again later.'};
    if(code===400&&!log&&section.body){const invalid=section.body.safeParse({unexpectedField:true});if(!invalid.success){const issues=invalid.error.issues;const account=['admin','user'].includes(e.mod);const cause=account||e.mod==='order'?issues:[{key:'body',issues:issues.map(i=>({message:i.message,path:i.path}))}];const media=op.responses[code].content['application/json'];delete media.example;media.examples={production:{value:sample},...(e.mod==='payment'?{}:{developmentValidation:{summary:'MODE=DEV only; stack is also normally present.',value:{success:false,message:validationMessage,cause}}})};}}
  }
  const openPath=e.path.replace(/:(\w+)/g,'{$1}'); spec.paths[openPath]??={}; if(spec.paths[openPath][e.method])throw Error('Duplicate '+e.path);spec.paths[openPath][e.method]=op;
  const pmPath=e.path.replace(/:(\w+)/g,(_,k)=>`{{${k==='id'?(e.mod==='admin'?'adminId':'customerId'):k}}}`);
  const query=op.parameters.filter(p=>p.in==='query').map(p=>({key:p.name,value:p.name==='after'?'{{cursor}}':String(p.example),disabled:!p.required,description:p.description}));
  const headers=[{key:'Accept-Language',value:'{{acceptLanguage}}'}];
  if(e.handler==='checkout')headers.push({key:'Idempotency-Key',value:e.mod==='order'?'{{idempotencyKey}}':'{{paymentIdempotencyKey}}'});
  if(e.handler==='webhook')headers.push({key:'Stripe-Signature',value:'{{stripeSignature}}'});
  let auth={type:'noauth'};
  if(e.auth==='admin'||e.auth==='customer')auth={type:'apikey',apikey:[{key:'key',value:'Authorization',type:'string'},{key:'value',value:e.auth==='admin'?'admin {{adminToken}}':'user {{customerToken}}',type:'string'},{key:'in',value:'header',type:'string'}]};
  if(e.auth.startsWith('optional'))headers.push({key:'Authorization',value:'user {{customerToken}}',disabled:true,description:'Enable for customer personalization.'});
  const request={method:e.method.toUpperCase(),header:headers,auth,url:{raw:'{{baseUrl}}'+pmPath+(query.some(q=>!q.disabled)?'?'+query.filter(q=>!q.disabled).map(q=>q.key+'='+encodeURIComponent(q.value)).join('&'):''),host:['{{baseUrl}}'],path:pmPath.slice(1).split('/'),...(query.length?{query}:{})},description:op.description+'\n\n'+(input.cookies?'Required refresh cookie: '+Object.keys(input.cookies.properties).join(', ')+'. Login first and retain the Postman cookie jar. ':'')+JSON.stringify({roles:e.roles,requestSchemas:input},null,2)};
  if(op.requestBody) {
    if(e.policy) {
      request.body={mode:'formdata',formdata:Object.entries(requestVariables(bodyEx)).filter(([k])=>!e.policy.fields.some(f=>f.name===k)).map(([key,v])=>({key,value:typeof v==='object'?JSON.stringify(v):String(v),type:'text',disabled:!(input.body.required||[]).includes(key)}))};
      // At least one update field must remain enabled.
      if(request.body.formdata.length && !request.body.formdata.some(x=>!x.disabled))request.body.formdata[0].disabled=false;
      for(const f of e.policy.fields)request.body.formdata.push({key:f.name,type:'file',src:[],disabled:!(input.body.required||[]).includes(f.name),description:`Select up to ${f.maxCount} JPEG/PNG/WebP file(s); ${f.maxBytes/1048576} MiB each.`});
    } else {headers.push({key:'Content-Type',value:'application/json'});request.body={mode:'raw',raw:JSON.stringify(requestVariables(bodyEx),null,2),options:{raw:{language:'json'}}};}
  }
  const item={name:`${e.method.toUpperCase()} ${e.path}`,request,response:[]};
  for(const [code,response]of Object.entries(op.responses)) {const media=response.content?.['application/json'];item.response.push({name:response.description,originalRequest:clone(request),status:code==='204'?'No Content':Number(code)<300?'OK':'Error',code:Number(code),header:media?[{key:'Content-Type',value:'application/json'}]:[],body:media?JSON.stringify(media.example||media.examples?.production?.value||example(media.schema),null,2):''});if(media?.examples?.developmentValidation)item.response.push({name:'Development validation error (MODE=DEV)',originalRequest:clone(request),status:'Bad Request',code:400,header:[{key:'Content-Type',value:'application/json'}],body:JSON.stringify(media.examples.developmentValidation.value,null,2)});}
  if((e.mod==='auth'&&['login','googleLogin','refreshToken'].includes(e.handler))||(e.mod==='admin'&&['login','refresh'].includes(e.handler)))item.event=[{listen:'test',script:{type:'text/javascript',exec:[`if (pm.response.code === 200) { const data = pm.response.json(); if (data.tokens && data.tokens.accessToken) pm.environment.set('${e.mod==='admin'?'adminToken':'customerToken'}', data.tokens.accessToken); }`]}}];
  const title=titles[e.mod];if(!folders[title]){folders[title]={name:title,item:[]};collection.item.push(folders[title]);}folders[title].item.push(item);
}

spec['x-manual-review']=[
  {endpoints:['GET /api/v1/products/{productId}'],note:'Admin authentication is accepted but implementation still fetches active products only.'},
  {endpoints:['GET /api/v1/products/category/{categoryId}'],note:'Optional customer authentication is performed but isFavorited is not added by this controller.'},
  {endpoints:['POST /api/v1/auth/test-revoke'],note:'Development-only conditional endpoint; intentionally included in route count.'},
  {endpoints:['POST /api/v1/payments/webhook'],note:'Example cannot be replayed without a fresh valid signature over its exact bytes and matching provider/database state.'}
];
collection.info.description+='\n\nManual review notes:\n'+JSON.stringify(spec['x-manual-review'],null,2);
const counts={};for(const e of endpoints)counts[titles[e.mod]]=(counts[titles[e.mod]]||0)+1;
spec['x-route-inventory']={count:endpoints.length,counts,explicitMethodsOnly:true,customerManagementAliasesIncluded:true};
const failures=[];
for(const {e,schema,example:ex}of exampleChecks){const result=schema.safeParse(ex);if(!result.success)failures.push({endpoint:e.method+' '+e.path,issues:result.error.issues});}
if(failures.length){console.error(JSON.stringify(failures,null,2));throw Error('Request examples failed Zod validation');}
const environment={id:'70ace7f0-3262-43bc-adb5-7356ad349d1b',name:'Ecommerce Backend — Local',values:Object.entries(envValues).map(([key,value])=>({key,value,enabled:true,type:/Token|Signature/.test(key)?'secret':'default'})),_postman_variable_scope:'environment'};
for(const [name,value]of Object.entries({'openapi.json':spec,'postman-collection.json':collection,'environment.json':environment}))fs.writeFileSync(path.join(__dirname,name),JSON.stringify(value,null,2)+'\n');
console.log(JSON.stringify({endpoints:endpoints.length,counts,validatedBodyExamples:exampleChecks.length,validatedQueryExamples:queryExampleChecks},null,2));

