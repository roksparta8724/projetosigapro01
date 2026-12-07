import { CircleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import "./record-activity-alert.css";
export function RecordActivityAlert({to,onClick,disabled=false}:{to?:string;onClick?:()=>void;disabled?:boolean}){
 const label="Nova movimentação — abrir para consultar";
 const icon=<CircleAlert size={15} strokeWidth={2.5} aria-hidden="true"/>;
 return to?<Link to={to} className="sig-record-activity-alert" title={label} aria-label={label}>{icon}</Link>:
  <button type="button" className="sig-record-activity-alert" disabled={disabled} onClick={onClick} title={label} aria-label={label}>{icon}</button>;
}
