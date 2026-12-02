const fs=require('node:fs');
const e=require('node:util').parseEnv(fs.readFileSync('.env','utf8'));
const deep=new URL(e.DEEPSEEK_BASE_URL||'https://api.deepseek.com');
if(deep.origin!=='https://api.deepseek.com') throw Error('Unexpected DeepSeek origin');
const targets={
 deepseek:[deep.href.replace(/\/$/,''),'deepseek-flash',{thinking:{type:'disabled'}}],
 openrouter:['https://openrouter.ai/api/v1','openai/gpt-4.1-mini',{}],
 meta:['https://api.meta.ai/v1','muse-spark-1.3',{}],
 mistral:['https://api.mistral.ai/v1','mistral-small-latest',{}],
 groq:['https://api.groq.com/openai/v1','openai/gpt-oss-120b',{reasoning_effort:'low'}],
 byteplus:['https://ark.ap-southeast.bytepluses.com/api/v3','dola-seed-2-1-turbo-260628',{thinking:{type:'disabled'}}],
 gemini:['https://generativelanguage.googleapis.com/v1beta','gemini-2.5-flash',{generationConfig:{maxOutputTokens:3600,thinkingConfig:{thinkingBudget:0}}}]
};
const prompt=fs.readFileSync('cat-simulators/prompt.txt','utf8').replace(/^\uFEFF/,'').trim();
const selection=new Set(process.argv.slice(2));
const results={};
async function generate([name,[base,model,options]]){
 model=process.env['CAT_MODEL_'+name.toUpperCase()]||model;
 const key=e[name.toUpperCase()+'_API_KEY'];
 const google=name==='gemini';
 const start=Date.now();
 const headers={'Content-Type':'application/json',...(google?{'x-goog-api-key':key}:{Authorization:'Bearer '+key})};
 const payload= google?{contents:[{parts:[{text:prompt}]}],...options}:{model,messages:[{role:'user',content:prompt}],...(name==='meta'?{max_completion_tokens:3600}:{max_tokens:3600}),...options};
 let result={model};
 try{
  const r=await fetch(base+(google?'/models/'+model+':generateContent':'/chat/completions'),{method:'POST',headers,body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(95000)});
  const b=await r.json();
  const choice=b.choices?.[0];
  let source=google?b.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text).join(''):choice?.message?.content;
  result={model:b.model||b.modelVersion||model,http:r.status,seconds:Math.round((Date.now()-start)/100)/10,finish:choice?.finish_reason||b.candidates?.[0]?.finishReason};
  if(typeof source==='string'&&source.trim()){
   const fenced=source.match(/```(?:python|py)?\s*\n([\s\S]*?)```/i);
   source=(fenced?fenced[1]:source).trim();
   fs.writeFileSync('cat-simulators/generated/'+name+'.py',source+'\n');
  } else {
   const replacements=Object.values(e).filter(v=>v&&v.length>8);
   let error=String(b.error?.message||b.message||'No source text').slice(0,320);
   for(const secret of replacements) error=error.split(secret).join('[redacted]');
   result.error=error.replace(/https?:\S+/g,'[provider dashboard]').replace(/\b\d{8,}\b/g,'[account ID]').replace(/Request id:.*/i,'').trim();
  }
 }catch(error){result.error=error.name;}
 console.log(name,JSON.stringify(result));
 results[name]=result;
}
Promise.all(Object.entries(targets).filter(([n])=>!selection.size||selection.has(n)).map(generate)).then(()=>{
 const out='cat-simulators/evidence/providers.json';
 fs.writeFileSync(out,JSON.stringify({...fs.existsSync(out)&&JSON.parse(fs.readFileSync(out)),...results},null,2)+'\n');
});


