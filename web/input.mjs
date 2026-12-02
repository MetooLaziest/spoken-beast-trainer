export function rms(buffer) {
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

export async function capture(options) {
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
      ctx.audioWorklet.addModule(new URL('./mic.mjs',import.meta.url)),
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


export const autoListen=false;
export function playExample(id,audio) {
  audio.src='/audio/'+id+'.wav';
  return new Promise((resolve,reject)=>{
    audio.onended=resolve;
    audio.onerror=()=>reject(Error('示范音频未能播放。'));
    audio.play().catch(reject);
  });
}
