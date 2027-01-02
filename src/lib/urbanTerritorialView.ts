import {isValidUrbanCivilDate} from "@/lib/urbanPrecheck";
type Position=[number,number];
type Polygon=Position[][];
export type MapGeometry={type:"Polygon";coordinates:Polygon}|{type:"MultiPolygon";coordinates:Polygon[]};
export type MapFeature={zoneCode:string;geometry:MapGeometry};
export type TerritorialView={municipalityId:string;asOf:string;purpose:"visualization_only";status:"awaiting_verified_map"|"layer_too_complex"|"verified_map_available";version?:string;legalReference?:string;sourceSha256?:string;featureCount?:number;features?:MapFeature[]};
const isPosition=(value:unknown):value is Position=>Array.isArray(value)&&value.length===2&&value.every(v=>typeof v==="number"&&Number.isFinite(v))&&value[0]>=-75&&value[0]<=-30&&value[1]>=-35&&value[1]<=6;
function isPolygon(value:unknown):value is Polygon{
 return Array.isArray(value)&&value.length>0&&value.every(ring=>Array.isArray(ring)&&ring.length>=4&&ring.every(isPosition)&&ring[0][0]===ring.at(-1)[0]&&ring[0][1]===ring.at(-1)[1]);
}
export function validateTerritorialView(value:unknown,municipalityId:string):TerritorialView{
 const r=value as TerritorialView|null;
 if(!r||r.municipalityId!==municipalityId||r.purpose!=="visualization_only"||!isValidUrbanCivilDate(r.asOf)||!["awaiting_verified_map","layer_too_complex","verified_map_available"].includes(r.status))throw Error("Não foi possível confirmar a camada territorial deste município.");
 if(r.status==="verified_map_available"){
  if(!r.version||!r.legalReference||!/^[0-9a-f]{64}$/.test(r.sourceSha256??"")||!Array.isArray(r.features)||r.features.length<1||r.features.length>3000||r.featureCount!==r.features.length||JSON.stringify(r.features).length>2000000)throw Error("Camada territorial incompleta.");
  for(const f of r.features){
   if(!f||!(/^[A-Z0-9][A-Z0-9_(). /-]{0,79}$/.test(f.zoneCode))||!f.geometry||!(f.geometry.type==="Polygon"?isPolygon(f.geometry.coordinates):f.geometry.type==="MultiPolygon"&&Array.isArray(f.geometry.coordinates)&&f.geometry.coordinates.length>0&&f.geometry.coordinates.every(isPolygon)))throw Error("A camada contém geometria inválida.");
  }
 }else if(r.features?.length)throw Error("Camada não verificada não pode ser exibida.");
 return r;
}
export function prepareTerritorialDrawing(features:MapFeature[]){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 const polygons=(f:MapFeature)=>f.geometry.type==="Polygon"?[f.geometry.coordinates]:f.geometry.coordinates;
 // Local equirectangular projection with aspect correction at mean latitude.
 for(const f of features)for(const polygon of polygons(f))for(const ring of polygon)for(const [x,y] of ring){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)}
 const lonScale=Math.cos((minY+maxY)*Math.PI/360);
 const width=Math.max((maxX-minX)*lonScale,0.000001),height=Math.max(maxY-minY,0.000001);
 const scale=Math.min(960/width,640/height),xOffset=(1000-width*scale)/2,yOffset=(680-height*scale)/2;
 const point=([x,y]:Position)=>((x-minX)*lonScale*scale+xOffset).toFixed(2)+" "+((maxY-y)*scale+yOffset).toFixed(2);
 return features.map(f=>({zoneCode:f.zoneCode,path:polygons(f).flatMap(p=>p.map(r=>"M"+r.map(point).join(" L")+" Z")).join(" ")}));
}
