/** Local energy-based near-voice gate. It is not speaker recognition.
 * Keep sending silence to provider VAD, preserve short syllables after onset.
 * Higher threshold during playback reduces distant TV/echo false barge-ins.
 */
export class NearVoiceGate {
  private floor=0.004
  private hang=0
  private hits=0
  filter(buffer:ArrayBuffer,speaking:boolean,override=false):ArrayBuffer {
    const pcm=new Int16Array(buffer)
    if(!pcm.length)return buffer
    let power=0,peak=0
    for(const x of pcm){const y=Math.abs(x)/32768;power+=y*y;peak=Math.max(peak,y)}
    const rms=Math.sqrt(power/pcm.length)
    if(rms<0.02 && !this.hang && !this.hits) this.floor=Math.max(.001,Math.min(.012,this.floor*.97+rms*.03))
    const threshold=Math.max(speaking?.022:.009,this.floor*(speaking?4:2.5))
    if(override){this.hang=5;return buffer}
    const strong=rms>=threshold && peak>=threshold*1.7
    if(strong){this.hits++;if(this.hits>=2 || rms>=threshold*1.8){this.hang=5;return buffer}}
    else this.hits=0
    if(this.hang>0){this.hang--;return buffer}
    // Preserve normal listening onset at low threshold, but require sustained
    // energy while Cly is speaking to suppress false barge-ins.
    if(strong&&!speaking)return buffer
    return new ArrayBuffer(buffer.byteLength)
  }
}
