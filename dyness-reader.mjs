import http from "node:http";
import {createHash,createHmac,timingSafeEqual} from "node:crypto";
const required=["DYNESS_ID","DYNESS_SECRET","DYNESS_SN","READER_TOKEN_HASH"];
if(required.some(k=>!process.env[k])) throw new Error("Missing reader environment");
const expected=Buffer.from(process.env.READER_TOKEN_HASH,"hex");
const fields=["soc","soh","batteryVoltage","batteryCurrent","batteryStatus","cycleCount","maxChargeCurrent","maxDischargeCurrent","bmsBoardTemp","cellMaxTemperature","cellMinTemperature","chargeTemperatureUpperLimit","chargeTemperatureLowLimit","dischargeTemperatureUpperLimit","dischargeTemperatureLowLimit","moduleHighVoltageUpperLimit","moduleLowVoltage","moduleUnderVoltage","cellTempList","cellVoltageList","cellMinVoltage","cellMaxVoltage"];
let lastAttempt=0,last=null,pending=null;
async function read(){
 if(pending)return pending;
 if(Date.now()-lastAttempt<60000){if(last)return last;throw new Error("Cooling down");}
 lastAttempt=Date.now();
 pending=(async()=>{const path="/v2/GetRealTimeDataBySN",body=JSON.stringify({deviceSn:process.env.DYNESS_SN}),date=new Date().toUTCString();
 const md5=createHash("md5").update(body).digest("base64");
 const signature=createHmac("sha1",process.env.DYNESS_SECRET).update(["POST",md5,"application/json",date,path].join("\n")).digest("base64");
 const response=await fetch("https://open-api.dyness.com/openapi/ems-device"+path,{method:"POST",headers:{"Content-Type":"application/json;charset=UTF-8","Content-MD5":md5,Date:date,Authorization:"API "+process.env.DYNESS_ID+":"+signature},body,signal:AbortSignal.timeout(15000),redirect:"error"});
 const j=await response.json(); const info=j?.data?.batteryInfo;
 if(!response.ok||!["0","200"].includes(String(j.code))&&!j.success||!info||info.soc==null||info.batteryVoltage==null)throw new Error("Unavailable");
 last={ok:true,receivedTime:Date.now(),batteryInfo:Object.fromEntries(fields.filter(k=>info[k]!=null).map(k=>[k,info[k]]))};return last;
 })().catch(e=>{last=null;throw e}).finally(()=>{pending=null});return pending;
}
const send=(res,status,value)=>{res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(value));};
http.createServer(async(req,res)=>{
 if(req.method==="GET"&&req.url==="/healthz")return send(res,200,{ok:true});
 if(req.method!=="GET"||req.url!=="/v1/battery")return send(res,404,{ok:false});
 const supplied=(req.headers.authorization||"").match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]||"";
 const hash=createHash("sha256").update(supplied).digest();
 if(expected.length!==hash.length||!timingSafeEqual(expected,hash))return send(res,401,{ok:false});
 try{send(res,200,await read());}catch{send(res,503,{ok:false,error:"Dyness temporarily unavailable"});}
}).listen(Number(process.env.PORT||10000),"0.0.0.0");