// Bound the declared expansion before handing a document to the XML parser.
export function withinDocxBudget(bytes:Uint8Array){
  const view=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const end=view.lastIndexOf(Buffer.from([80,75,5,6]));
  if(end<0 || end+22>view.length) return false;
  const count=view.readUInt16LE(end+10);
  let cursor=view.readUInt32LE(end+16);
  if(count>1024 || count===0) return false;
  let size=0;
  let document=false;
  for(let i=0;i<count;i++){
    if(cursor+46>end || view.readUInt32LE(cursor)!==0x02014b50) return false;
    size+=view.readUInt32LE(cursor+24);
    if(size>32000000) return false;
    const length=view.readUInt16LE(cursor+28);
    if(view.toString("utf8",cursor+46,cursor+46+length)==="word/document.xml") document=true;
    cursor+=46+length+view.readUInt16LE(cursor+30)+view.readUInt16LE(cursor+32);
  }
  return document && cursor===end;
}
