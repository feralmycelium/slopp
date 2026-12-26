export function wav16(buffer){
  const n=buffer.length,channels=buffer.numberOfChannels,data=new DataView(new ArrayBuffer(44+n*channels*2));
  const text=(o,s)=>[...s].forEach((c,i)=>data.setUint8(o+i,c.charCodeAt(0)));
  text(0,'RIFF');data.setUint32(4,36+n*channels*2,true);text(8,'WAVEfmt ');data.setUint32(16,16,true);data.setUint16(20,1,true);
  data.setUint16(22,channels,true);data.setUint32(24,buffer.sampleRate,true);data.setUint32(28,buffer.sampleRate*channels*2,true);
  data.setUint16(32,channels*2,true);data.setUint16(34,16,true);text(36,'data');data.setUint32(40,n*channels*2,true);
  const lanes=[...Array(channels)].map((_,c)=>buffer.getChannelData(c));
  for(let i=0,o=44;i<n;i++)for(const lane of lanes){data.setInt16(o,Math.max(-1,Math.min(1,lane[i]))*32767,true);o+=2;}
  return new Uint8Array(data.buffer);
}

