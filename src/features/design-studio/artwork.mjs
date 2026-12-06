// These are preview-only bends, not production print specifications.
const profiles = {
 cups: {wrap: 0.99, bow: 0.09},
 water: {wrap: 0.97, bow: 0.04},
 sugar: {wrap: 0.47, bow: 0.025},
};
const mix = (a,b,t) => a+(b-a)*t;
const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);

export function artworkSurface(product,size){
 const p=product.polygon.map(point=>point.map(n=>n*size));
 const [tl,tr,br,bl]=p;
 const x=Math.floor(Math.min(...p.map(q=>q[0]))),y=Math.floor(Math.min(...p.map(q=>q[1])));
 const w=Math.ceil(Math.max(...p.map(q=>q[0])))-x,h=Math.ceil(Math.max(...p.map(q=>q[1])))-y;
 const width=Math.round((distance(tl,tr)+distance(bl,br))/2);
 const height=Math.round((distance(tl,bl)+distance(tr,br))/2);
 const uv=new Int32Array(w*h).fill(-1);
 const opacity=new Uint8Array(w*h);
 const {wrap=0,bow=0}=profiles[product.id]??{};
 const arc=Math.asin(wrap);
 const ax=tr[0]-tl[0],ay=tr[1]-tl[1],bx=bl[0]-tl[0],by=bl[1]-tl[1];
 const cx=br[0]-tr[0]-bl[0]+tl[0],cy=br[1]-tr[1]-bl[1]+tl[1];
 for(let row=0,i=0;row<h;row++)for(let col=0;col<w;col++,i++){
  const px=x+col+.5-tl[0],py=y+row+.5-tl[1];
  let u=.5,v=.5;
  // Invert the bilinear quadrilateral; the carton panel is visibly oblique.
  for(let j=0;j<4;j++){
   const dx=u*ax+v*bx+u*v*cx-px,dy=u*ay+v*by+u*v*cy-py;
   const ux=ax+v*cx,uy=ay+v*cy,vx=bx+u*cx,vy=by+u*cy;
   const det=ux*vy-uy*vx;
   if(Math.abs(det)<1)break;
   u-=(dx*vy-dy*vx)/det;v-=(dy*ux-dx*uy)/det;
  }
  if(u<0||u>=1||v<0||v>=1)continue;
  const curve=4*u*(1-u);
  v=(v-curve*bow)/(1-curve*bow*1.5);
  if(v<0||v>=1)continue;
  const projected=wrap ? .5+Math.asin((2*u-1)*wrap)/(2*arc) : u;
  uv[i]=(Math.floor(v*height)*width+Math.floor(projected*width))*4;
  opacity[i]=Math.min(255,Math.round(Math.min(u*width,(1-u)*width,v*height,(1-v)*height)*255));
 }
 return {x,y,w,h,width,height,uv,opacity};
}

export function artworkPlacement(width,height,imageWidth,imageHeight,scale,offset,offsetX){
 const fit=Math.min(width/imageWidth,height/imageHeight)*scale/100;
 return {width:imageWidth*fit,height:imageHeight*fit,
  x:(width-imageWidth*fit)/2+width*offsetX/100,y:(height-imageHeight*fit)/2+height*offset/100};
}

// Take light and material texture from the underlying mockup; transparent artwork
// leaves it exactly as it was. A small ink transparency prevents a sticker-like edge.
export function applyArtworkPixels(base,ink,uv,opacity){
 for(let i=0,dst=0;i<uv.length;i++,dst+=4){
  const src=uv[i];
  if(src<0||!ink[src+3])continue;
  const alpha=ink[src+3]*opacity[i]*.985/(255*255);
  const luma=.2126*base[dst]+.7152*base[dst+1]+.0722*base[dst+2];
  const shade=Math.max(.50,Math.min(1.07,(luma/235)**.92));
  const highlight=Math.max(0,luma-216)*.13;
  for(let ch=0;ch<3;ch++) base[dst+ch]=mix(base[dst+ch],Math.min(255,ink[src+ch]*shade+highlight),alpha);
 }
}
