// Logical-pixel eye anchors measured on each south-facing idle pose.
const anchors:Record<string,number[]>={
 '06':[19,27,24,5],'07':[19,27,24,4],'08':[21,29,27,5],'09':[18,26,25,4],
 '10':[19,27,24,4],'11':[19,27,25,4],'12':[20,27,25,4],'13A':[19,28,25,5],
 '13B':[15,23,22,5],'14':[19,27,25,5],'15':[20,27,28,4]
};
export function drawFaces(id:string,img:HTMLImageElement,width:number,height:number){
 const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
 const g=canvas.getContext('2d')!;g.drawImage(img,0,0);
 const a=anchors[id];if(!a)return canvas;
 const [l,r,y,h]=a,data=g.getImageData(0,0,img.width,height).data;
 // Match the brow, cheek and jaw to the standing pose, including seated frames.
 for(let origin=0;origin<img.width;origin+=width){
   let best=Infinity,dx=0,dy=0;
   for(let v=-4;v<=5;v++)for(let u=-2;u<=2;u++){
     let score=0;
     for(let j=y-4;j<=y+h+5;j++)for(let i=l-3;i<=r+5;i++){
       const p=(j*img.width+i)*4,q=p+4*(origin+u+v*img.width);
       score+=Math.min(70,Math.abs(data[p]-data[q]))+Math.min(60,Math.abs(data[p+1]-data[q+1]));
     }
     if(score<best){best=score;dx=u;dy=v;}
   }
   for(const left of [true,false]){
     const x=origin+dx+(left?l:r),top=y+dy;
     const px=(x:number,y:number,w:number,h:number,color:string)=>{g.fillStyle=color;g.fillRect(x,y,w,h)};
     px(x,top,3,h,'#382020');px(x+(left?0:2),top+1,1,h-1,'#fff6e6');
     px(x+1,top+1,1,1,'#fff9ee');px(x+(left?1:0),top+h-1,2,1,'#693d30');
     if(id==='13A'||id==='07')px(x,top+h-1,3,1,'#452e29');
   }
 }
 return canvas;
}
