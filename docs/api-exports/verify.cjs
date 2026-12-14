/* Run after generate.cjs. Validator dependencies live outside the project:
 * npm install --prefix "$env:TEMP/ecommerce-api-export-validation" --cache "$env:TEMP/ecommerce-api-export-npm-cache" --no-save --package-lock=false --ignore-scripts ajv ajv-draft-04 ajv-formats @apidevtools/swagger-parser
 */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const temp=path.join(os.tmpdir(),'ecommerce-api-export-validation');
const external=name=>require(path.join(temp,'node_modules',name));
const load=p=>require(path.join(root,'dist',p));
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const spec=JSON.parse(fs.readFileSync(path.join(__dirname,'openapi.json')));
const collection=JSON.parse(fs.readFileSync(path.join(__dirname,'postman-collection.json')));
const env=JSON.parse(fs.readFileSync(path.join(__dirname,'environment.json')));
async function main(){
  const schemaFile=path.join(temp,'postman-schema.json');
  if(!fs.existsSync(schemaFile)){const response=await fetch(collection.info.schema);assert(response.ok);fs.writeFileSync(schemaFile,await response.text());}
  const Ajv=external('ajv-draft-04');const ajv=new Ajv({strict:false,allErrors:true});
  external('ajv-formats')(ajv);
  assert(ajv.validate(JSON.parse(fs.readFileSync(schemaFile)),collection),JSON.stringify(ajv.errors));
  await external('@apidevtools/swagger-parser').validate(structuredClone(spec));
  const Ajv2020=external('ajv/dist/2020');const sampleValidator=new Ajv2020({strict:false,allErrors:true,validateFormats:false});
  let responseExamples=0;
  for(const [route,methods]of Object.entries(spec.paths))for(const [method,op]of Object.entries(methods))for(const [status,response]of Object.entries(op.responses)){
    const media=response.content?.['application/json'];if(!media)continue;
    const validate=sampleValidator.compile({...media.schema,components:spec.components});
    const samples=media.examples?Object.values(media.examples).map(e=>e.value):media.example!==undefined?[media.example]:[];
    for(const sample of samples){assert(validate(sample),`${method} ${route} ${status}: ${JSON.stringify(validate.errors)}`);responseExamples++;}
  }
  const roots=[];const app=read('src/app.controller.ts');
  const imports={};
  for(const m of app.matchAll(/import\s*\{([^}]+)\}\s*from\s*'([^']+)'/g))for(const part of m[1].split(',')){const [original,alias]=part.trim().split(/\s+as\s+/);imports[alias||original]={original,file:m[2]};}
  for(const m of app.matchAll(/app\.use\('([^']+)'[^;]*?,\s*(\w+Router|ordersRouter|createSystemLogRouter\(logRateStores\))\);/g)){
    const name=m[2].startsWith('createSystemLogRouter')?'createSystemLogRouter':m[2];const imp=imports[name];assert(imp,'Missing route import '+name);
    const mod=load(imp.file.replace(/^\.\//,'')+'.js');let router=mod[imp.original];if(name==='createSystemLogRouter')router=router();roots.push([m[1],router]);
  }
  const nested=new Map([
    [load('Modules/user/user.routes.js').userRouter,'/users'],
    [load('Modules/review/review.routes.js').adminReviewRouter,'/reviews'],
    [load('Modules/review/review.routes.js').customerReviewRouter,''],
  ]);
  const runtime=[];
  function walk(router,prefix){for(const layer of router.stack){if(layer.route){for(const method of Object.keys(layer.route.methods)){const p=prefix+(layer.route.path==='/'?'':layer.route.path);runtime.push(method.toUpperCase()+' '+p.replace(/:(\w+)/g,'{$1}'));}}else if(layer.handle?.stack){assert(nested.has(layer.handle),'Unknown nested router');walk(layer.handle,prefix+nested.get(layer.handle));}}}
  for(const [prefix,router]of roots)walk(router,prefix);
  for(const m of app.matchAll(/app\.(get|post|put|patch|delete)\('([^']+)'/g))runtime.push(m[1].toUpperCase()+' '+m[2]);
  const exported=Object.entries(spec.paths).flatMap(([p,methods])=>Object.keys(methods).map(m=>m.toUpperCase()+' '+p));
  assert.equal(new Set(runtime).size,runtime.length,'Duplicate runtime routes');
  assert.deepEqual(exported.sort(),runtime.sort(),'Express route inventory mismatch');
  const requests=collection.item.flatMap(folder=>folder.item);
  assert.equal(requests.length,runtime.length);
  const vars=new Set(env.values.map(v=>v.key));
  for(const m of JSON.stringify(collection).matchAll(/\{\{([^}]+)\}\}/g))assert(vars.has(m[1]),'Unresolved variable '+m[1]);
  const opIds=[];
  for(const [p,methods]of Object.entries(spec.paths))for(const op of Object.values(methods)){
    opIds.push(op.operationId);
    for(const m of p.matchAll(/\{([^}]+)\}/g))assert(op.parameters.some(x=>x.name===m[1]&&x.in==='path'&&x.required));
    for(const security of op.security)for(const key of Object.keys(security))assert(spec.components.securitySchemes[key]);
  }
  assert.equal(new Set(opIds).size,opIds.length,'Duplicate operation IDs');
  function refs(value){if(!value||typeof value!=='object')return;if(value.$ref){assert(value.$ref.startsWith('#/'),'External reference');let node=spec;for(const part of value.$ref.slice(2).split('/'))node=node?.[part];assert(node,'Unresolved '+value.$ref);}Object.values(value).forEach(refs);}
  refs(spec);
  console.log(JSON.stringify({postmanCollectionSchema:'v2.1 valid',openapi:'3.1 valid (Swagger Parser)',runtimeRoutes:runtime.length,documentedOperations:exported.length,collectionRequests:requests.length,validatedResponseExamples:responseExamples,environmentVariables:vars.size,unresolvedReferences:0,duplicateOperations:0},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
