if (typeof AudioWorkletProcessor !== "undefined") {
  class CommandCapture extends AudioWorkletProcessor {
    constructor() {
      super();
      this.buffer = new Float32Array(1024);
      this.used = 0;
    }

    process(inputs) {
      const input = inputs[0]?.[0];
      if (!input) return true;
      let offset = 0;
      while (offset < input.length) {
        const count = Math.min(input.length - offset, this.buffer.length - this.used);
        this.buffer.set(input.subarray(offset, offset + count), this.used);
        offset += count;
        this.used += count;
        if (this.used === this.buffer.length) {
          this.port.postMessage(this.buffer, [this.buffer.buffer]);
          this.buffer = new Float32Array(1024);
          this.used = 0;
        }
      }
      return true;
    }
  }
  registerProcessor("echo-command-capture", CommandCapture);
}

function rms(buffer) {
  let power = 0;
  for (const value of buffer) power += value * value;
  return Math.sqrt(power / Math.max(1, buffer.length));
}

// Game loudness uses microphone RMS with an arbitrary 90 dB offset.
// Hardware gain, operating-system processing and microphone distance affect it.
export function estimateDb(amplitude) {
  return Math.round(Math.max(0, Math.min(90, 90 + 20 * Math.log10(Math.max(1e-9, amplitude)))));
}

function captureError(error) {
  if (error?.name === "AbortError") return error;
  const messages = {
    NotAllowedError: "麦克风权限未开启，请在浏览器的网站设置中允许录音。",
    SecurityError: "浏览器限制了麦克风访问，请在 localhost 或 HTTPS 下打开。",
    NotFoundError: "未找到可用麦克风，请连接设备后再试。",
    NotReadableError: "无法读取麦克风，请检查输入设备或关闭占用麦克风的应用。",
  };
  return messages[error?.name] ? new Error(messages[error.name]) : error;
}

// The robot's microphone array belongs to the RK3588 voice board. The chest
// app delivers its PCM on this local origin while it holds a microphone lease.
async function captureRobot({ signal, onReady, onLevel, consume }) {
  const controller = new AbortController();
  const session = crypto.randomUUID();
  const sampleRate = 16000;
  const abort = () => controller.abort();
  const onHidden = () => { if (document.hidden) abort(); };
  if (signal?.aborted) throw new DOMException("已取消录音", "AbortError");
  signal?.addEventListener("abort", abort, { once: true });
  window.addEventListener("chestpause", abort);
  const headers = { "X-Echo-Session": session };
  async function request(action, timeout) {
    const timeoutSignal = AbortSignal.timeout(timeout);
    const requestSignal = action === "stop" ? timeoutSignal : AbortSignal.any([controller.signal, timeoutSignal]);
    let response;
    try {
      response = await fetch("/robot-mic/" + action, { headers, cache: "no-store", signal: requestSignal });
    } catch (error) {
      if (controller.signal.aborted) throw new DOMException("已取消录音", "AbortError");
      throw new Error("小方麦克风连接超时或已断开，请重新开启麦克风。");
    }
    if (response.status === 403) throw new Error("请在小方的应用权限中允许「口语驯兽师」使用麦克风，再点开启。");
    if (response.status === 401) throw new Error("小方的语音服务尚未与游戏配对。");
    if (response.status === 409) throw new Error("小方麦克风正在使用中或本次监听已结束，请稍后重试。");
    if (!response.ok) throw new Error("未能连上小方的麦克风阵列，请检查机器人语音服务。");
    return response;
  }

  try {
    await request("start", 70000);
    // Android's permission dialog may temporarily obscure the WebView while
    // start is pending. Once permission is granted, hiding the game ends input.
    document.addEventListener("visibilitychange", onHidden);
    controller.signal.throwIfAborted();
    let handle;
    const finished = new Promise((resolve, reject) => { handle = consume(sampleRate, resolve, reject); });
    async function read() {
      let lastAudio = performance.now();
      let ready = false;
      while (!controller.signal.aborted) {
        const response = await request("poll", 5000);
        const bytes = new DataView(await response.arrayBuffer());
        controller.signal.throwIfAborted();
        if (bytes.byteLength % 2) throw new Error("小方麦克风的音频数据不完整，请重新开启麦克风。");
        if (bytes.byteLength) {
          if (!ready) {
            ready = true;
            onReady?.();
            controller.signal.throwIfAborted();
          }
          lastAudio = performance.now();
          // 20 ms blocks keep speech boundaries independent of HTTP packet size.
          for (let offset = 0; offset < bytes.byteLength; offset += 640) {
            const part = new Float32Array(Math.min(640, bytes.byteLength - offset) / 2);
            for (let i = 0; i < part.length; i++) part[i] = bytes.getInt16(offset + 2 * i, true) / 32768;
            const amplitude = rms(part);
            onLevel?.(estimateDb(amplitude));
            handle(part, amplitude, performance.now() - (bytes.byteLength - offset) / (2 * sampleRate) * 1000);
          }
        } else if (performance.now() - lastAudio > 5000) {
          throw new Error("小方麦克风阵列尚未返回声音，请重新开启麦克风。");
        }
        await new Promise(resolve => setTimeout(resolve, 60));
      }
      controller.signal.throwIfAborted();
    }
    return await Promise.race([finished, read()]);
  } finally {
    abort();
    signal?.removeEventListener("abort", abort);
    window.removeEventListener("chestpause", abort);
    document.removeEventListener("visibilitychange", onHidden);
    // The bridge also expires abandoned sessions if an activity is killed.
    await request("stop", 4000).catch(() => {});
  }
}

let lastRobotCapture = Promise.resolve();
async function capture(options) {
  if (globalThis.location?.origin === "https://appassets.androidplatform.net") {
    const next = lastRobotCapture.then(() => captureRobot(options));
    lastRobotCapture = next.catch(() => {});
    return next;
  }
  const { signal, onReady, onLevel, consume } = options;
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  const media = globalThis.navigator?.mediaDevices;
  if (signal?.aborted) throw new DOMException("已取消录音", "AbortError");
  if (!Audio || !media?.getUserMedia || !globalThis.AudioWorkletNode)
    throw new Error("录音需要支持麦克风的浏览器，请通过 localhost 或 HTTPS 打开。");

  const ctx = new Audio();
  let stream, source, node, timeout, endedTrack;
  let closed = false;
  let interrupt;
  const interrupted = new Promise((_, reject) => { interrupt = reject; });
  const abort = () => interrupt(new DOMException("已取消录音", "AbortError"));
  const lostInput = () => interrupt(new Error("麦克风连接已中断，请重新录音。"));
  signal?.addEventListener("abort", abort, { once: true });
  const stopTracks = mediaStream => mediaStream?.getTracks().forEach(track => track.stop());

  try {
    // Request playback activation in the initiating user gesture. Permission
    // may arrive after cancellation, so a late stream also needs releasing.
    const ready = Promise.all([
      ctx.resume(),
      ctx.audioWorklet.addModule(import.meta.url),
      media.getUserMedia({ audio: { channelCount: 1, autoGainControl: false, noiseSuppression: true } })
        .then(acquired => {
          if (closed || signal?.aborted) stopTracks(acquired);
          else {
            stream = acquired;
            endedTrack = stream.getAudioTracks()[0];
            endedTrack?.addEventListener("ended", lostInput);
          }
        }),
    ]);
    await Promise.race([ready, interrupted]);
    source = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, "echo-command-capture", { channelCount: 1 });
    let lastData = performance.now();
    const finished = new Promise((resolve, reject) => {
      const handle = consume(ctx.sampleRate, resolve, reject);
      node.port.onmessage = ({ data }) => {
        lastData = performance.now();
        const amplitude = rms(data);
        try {
          onLevel?.(estimateDb(amplitude));
          handle(data, amplitude, lastData - 1000 * data.length / ctx.sampleRate);
        } catch (error) {
          reject(error);
        }
      };
    });
    node.onprocessorerror = lostInput;
    source.connect(node);
    node.connect(ctx.destination); // Worklet output is silent.
    onReady?.();
    timeout = setInterval(() => {
      if (performance.now() - lastData > 5000) lostInput();
    }, 1500);
    return await Promise.race([finished, interrupted]);
  } catch (error) {
    throw captureError(error);
  } finally {
    closed = true;
    clearInterval(timeout);
    signal?.removeEventListener("abort", abort);
    endedTrack?.removeEventListener("ended", lostInput);
    stopTracks(stream);
    source?.disconnect();
    if (node) {
      node.port.onmessage = null;
      node.port.close();
      node.disconnect();
    }
    await ctx.close().catch(() => {});
  }
}

// A 100 Hz high-pass suppresses motor rumble. Estimate ambient RMS before arming.
export function segmentSpeech(sampleRate, {onSpeech, onAudio, onMiss, onCalibrated}) {
  const coefficient=Math.exp(-2*Math.PI*100/sampleRate);
  let oldInput=0,oldOutput=0,calibrated=false,calibrationSamples=0;
  let noise=.001,run=0,chunks=[],lead=[],length=0,voiced=0,quiet=0,peak=0;
  let onset=0;
  const ambient=[];
  function reset(){chunks=[];lead=[];length=voiced=quiet=run=peak=0;}
  return (raw,unused,at=performance.now())=>{
    const data=new Float32Array(raw.length);
    for(let i=0;i<raw.length;i++){
      oldOutput=coefficient*(oldOutput+raw[i]-oldInput);
      oldInput=raw[i]; data[i]=oldOutput;
    }
    const power=rms(data);
    if(!calibrated){
      ambient.push(power);calibrationSamples+=data.length;
      if(calibrationSamples>=sampleRate*.48){
        ambient.sort((a,b)=>a-b);
        noise=Math.max(.0005,ambient[Math.floor(ambient.length*.25)]);
        calibrated=true;onCalibrated?.();
      }
      return;
    }
    const loud=power>=Math.max(.003,noise*(chunks.length?1.65:2.4));
    if(!chunks.length){
      lead.push(data);if(lead.length>6)lead.shift();
      if(!loud){run=0;noise+=.045*(power-noise);return;}
      if(run===0)onset=at;
      run+=data.length;
      if(run<sampleRate*.045)return;
      onSpeech?.(onset);
      chunks=lead.slice(0,-1);length=chunks.reduce((n,x)=>n+x.length,0);
    }
    chunks.push(data);length+=data.length;peak=Math.max(peak,power);
    if(loud){voiced+=data.length;quiet=0;}else quiet+=data.length;
    if(quiet>=sampleRate*.64){
      if(voiced>=sampleRate*.105 && peak>=Math.max(.005,noise*2.8)){
        const pcm=new Float32Array(length);let offset=0;
        for(const block of chunks){pcm.set(block,offset);offset+=block.length;}
        onAudio(pcm);
      }else onMiss?.('声音太短，已忽略。');
      reset();
    }else if(length>=sampleRate*9){
      const tail=chunks.slice(-20).map(rms).sort((a,b)=>a-b);
      noise=Math.max(noise,tail[Math.floor(tail.length*.2)]);
      onMiss?.('环境声音较多，可说「开启专注」。');reset();
    }
  };
}

/** Resolves when onRecord returns false, or rejects on abort/device failure. */
export function listenCommands({ signal, onStatus, onLevel, onRecord, onMiss }) {
  return capture({
    signal, onLevel,
    consume(sampleRate, resolve, reject) {
      let processing = false, onset;
      const handle = segmentSpeech(sampleRate, {
        onCalibrated: () => onStatus?.("listening"),
        onSpeech: at => { onset = at; onStatus?.("speech", at); },
        onMiss: text => { onMiss?.(text); onStatus?.("listening"); },
        onAudio(pcm) {
          processing = true;
          onStatus?.("processing");
          Promise.resolve().then(() => {
            if (signal?.aborted) return false;
            return onRecord({pcm: pcm16(pcm, sampleRate), onset});
          }).then(keepGoing => {
            if (keepGoing === false) { resolve(); return; }
            processing = false;
            if (!signal?.aborted) onStatus?.("listening");
          }, reject);
        },
      });
      return (data, amplitude, at) => {
        if (!processing && !signal?.aborted) handle(data, amplitude, at);
      };
    },
  });
}

export function pcm16(samples, rate) {
  const ratio = rate / 16000;
  // The acoustic model needs a short quiet lead-in to hear initial consonants.
  const lead = 4000;
  const out = new Int16Array(lead + Math.round(samples.length / ratio));
  for (let i = 0; i < out.length - lead; i++) {
    const from = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.max(from+1, Math.floor((i+1)*ratio)));
    let sum = 0;
    for (let j=from; j<end; j++) sum += samples[j];
    out[i+lead] = Math.round(Math.max(-1, Math.min(1, sum / (end-from))) * 32767);
  }
  return out;
}
