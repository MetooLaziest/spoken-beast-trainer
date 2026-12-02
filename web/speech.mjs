export async function recognize(lang, deck, pcm, group) {
  const response=await fetch('/api/'+lang+(pcm?'/score':'/ready')+(group===undefined?'':'?group='+group),{method:'POST',body:pcm||null,
    headers:{'Content-Type':'application/octet-stream'},signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw Error('本地识别服务未就绪，请检查语言模型并重试。');
  return response.json();
}
