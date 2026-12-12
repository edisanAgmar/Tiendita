const http=require("http"),fs=require("fs"),path=require("path"),crypto=require("crypto"),{Pool}=require("pg");
const {DATABASE_URL,CLAVE_FAMILIA,PIN_PAPAS,PORT=3000}=process.env;
if(!DATABASE_URL||!CLAVE_FAMILIA||!PIN_PAPAS){console.error("Faltan DATABASE_URL, CLAVE_FAMILIA o PIN_PAPAS");process.exit(1)}
const db=new Pool({connectionString:DATABASE_URL});
db.on("error",e=>console.error(e.message));
const base={puntos:0,historial:[],pendientes:[],
actividades:[["a1","Lavar los trastes",15],["a2","Poner la mesa",5],["a3","Levantar la mesa",5],["a4","Tender su cama",10]].map(([id,n,v])=>({id,n,v})),
productos:[["p1","Sabritas",50,"🍟"],["p2","Refresco",60,"🥤"],["p3","Negritos",45,"🧁"]].map(([id,n,v,e])=>({id,n,v,e}))};
const igual=(a,b)=>{const x=s=>crypto.createHash("sha256").update(String(s)).digest();return crypto.timingSafeEqual(x(a),x(b))};
let fallos=0;setInterval(()=>fallos=0,15*60*1000);
const fail=(m,c=400)=>{throw Object.assign(new Error(m),{c})};
function aplicar(d,{op,id,lista,n,v,e,s,visto},papa){
 if(op!=="compra"&&!papa)fail("Solo mamá o papá",403);
 const anota=(txt,p)=>{d.historial.unshift({txt,p,f:Date.now()});d.historial.length=Math.min(d.historial.length,200)};
 const busca=l=>d[l].find(i=>i.id===id)||fail("Eso ya no existe");
 const num=Math.trunc(Number(v)),nombre=String(n||"").trim().slice(0,60);
 if(op==="compra"){const x=busca("productos");if(x.v!==visto)fail("El precio cambió, revísalo");if(!(x.s>0))fail("Producto agotado");if(d.puntos<x.v)fail("Todavía no te alcanza");x.s--;d.puntos-=x.v;d.pendientes.push({id:crypto.randomUUID(),pid:x.id,n:x.n,v:x.v,e:x.e});anota("Compra: "+x.n,-x.v)}
 else if(op==="gana"){const x=busca("actividades");d.puntos+=x.v;anota(x.n,x.v)}
 else if(op==="entrega"||op==="cancela"){const x=busca("pendientes");d.pendientes=d.pendientes.filter(i=>i!==x);if(op==="cancela"){const p=d.productos.find(i=>i.id===x.pid);if(p)p.s=(p.s||0)+1;d.puntos+=x.v;anota("Devolución: "+x.n,x.v)}}
 else if(op==="tema"){if(!["normal","navidad","sanvalentin","halloween","muertos","ninos","cumple"].includes(id))fail("Tema no válido");d.tema=id}
 else if(op==="ajuste"){if(!nombre||!num||Math.abs(num)>100000)fail("Datos no válidos");if(d.puntos+num<0)fail("No puede quedar en negativo");d.puntos+=num;anota(nombre,num)}
 else if((op==="borra"||op==="guarda")&&["productos","actividades"].includes(lista)){
  if(op==="borra"){d[lista]=d[lista].filter(i=>i.id!==id);return}
  if(!nombre||num<1||num>100000||Number.isNaN(num))fail("Datos no válidos");
  const x={id:id||crypto.randomUUID(),n:nombre,v:num};if(lista==="productos"){x.e=String(e||"").trim().slice(0,8)||"🎁";x.s=Number(s);if(String(s??"").trim()===""||!Number.isInteger(x.s)||x.s<0||x.s>10000)fail("Inventario no válido")}
  const i=d[lista].findIndex(y=>y.id===x.id);i<0?d[lista].push(x):d[lista][i]=x}
 else fail("Acción desconocida")}
async function cambiar(cuerpo,papa){
 const c=await db.connect();
 try{await c.query("BEGIN");const d=(await c.query("SELECT datos FROM tienda WHERE id=1 FOR UPDATE")).rows[0].datos;
  aplicar(d,cuerpo,papa);await c.query("UPDATE tienda SET datos=$1 WHERE id=1",[JSON.stringify(d)]);await c.query("COMMIT");return d}
 catch(e){await c.query("ROLLBACK");throw e}finally{c.release()}}
const server=http.createServer(async(req,res)=>{
 const json=(c,o)=>{res.writeHead(c,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(o))};
 try{
  if(req.method==="GET"&&req.url==="/"){const pagina=fs.readFileSync(path.join(__dirname,"public/index.html"));res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});return res.end(pagina)}
  if(!req.url.startsWith("/api/"))return json(404,{error:"No existe"});
  if(fallos>=20)fail("Demasiados intentos. Espera 15 minutos",429);
  const leer=k=>{try{return decodeURIComponent(req.headers[k]||"")}catch{return""}};
  if(!igual(leer("x-clave"),CLAVE_FAMILIA)){fallos++;fail("Clave de familia incorrecta",401)}
  const pin=leer("x-pin");let papa=false;
  if(pin){if(!igual(pin,PIN_PAPAS)){fallos++;fail("PIN incorrecto",403)}papa=true}
  if(req.method==="GET"&&req.url==="/api/estado")return json(200,(await db.query("SELECT datos FROM tienda WHERE id=1")).rows[0].datos);
  if(req.method==="POST"&&req.url==="/api/accion"){
   let t="";for await(const p of req){t+=p;if(t.length>5000)fail("Muy grande",413)}
   let cuerpo;try{cuerpo=JSON.parse(t)}catch{fail("Datos no válidos")}
   return json(200,await cambiar(cuerpo||{},papa))}
  json(404,{error:"No existe"})
 }catch(e){if(!e.c)console.error(e);json(e.c||500,{error:e.c?e.message:"Error del servidor"})}});
(async()=>{
 await db.query("CREATE TABLE IF NOT EXISTS tienda(id int PRIMARY KEY, datos jsonb NOT NULL)");
 await db.query("INSERT INTO tienda VALUES(1,$1) ON CONFLICT DO NOTHING",[JSON.stringify(base)]);
 server.listen(PORT,()=>console.log("Tiendita en puerto "+PORT));
})().catch(e=>{console.error(e);process.exit(1)});
