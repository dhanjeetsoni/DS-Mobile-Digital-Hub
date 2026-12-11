import React, { useState, useMemo, useEffect } from "react";
import {listStaffAccounts,type StaffProfile} from "../services/staffAuth";
import {optionalCash,closeAttendance,canStartShift} from "../utils/staffRecords";
import {
  Users,
  Clock,
  CheckCircle2,
  LogIn,
  LogOut,
  Calendar,
  AlertTriangle,
  FileSpreadsheet,
  ShieldCheck,
  Plus,
  Trash2,
  DollarSign,
  Coffee,
} from "lucide-react";
import { Database, StaffAttendanceRecord } from "../types";
import { inr } from "../utils/indianCurrency";
import { todayStr, nowTimeStr, uid } from "../utils/fifoEngine";
import { StaffWorkRecords } from "./StaffWorkRecords";

interface StaffAttendanceViewProps {
  db: Database;
  storeId?:string;
  currentUser:string;
  currentUserId:string;
  ownerTools:boolean;
  onUpdateDb: (updater:(db:Database)=>Database) => void;
  showToast: (msg: string, kind?: "green" | "red" | "amber") => void;
}

export const StaffAttendanceView: React.FC<StaffAttendanceViewProps> = ({
  db,storeId,currentUser,currentUserId,ownerTools,
  onUpdateDb,
  showToast,
}) => {
  const [selectedStaff, setSelectedStaff] = useState("");
  const [roster,setRoster]=useState<StaffProfile[]>([]),[rosterError,setRosterError]=useState("");
  useEffect(()=>{let active=true;setRoster([]);setSelectedStaff(currentUserId);setRosterError("");if(ownerTools&&storeId)void listStaffAccounts(storeId).then(r=>{if(active)setRoster(r);}).catch(()=>{if(active)setRosterError("Staff accounts unavailable; reconnect to load the roster.");});return()=>{active=false;};},[storeId,currentUserId,ownerTools]);
  const [counterRole, setCounterRole] = useState<
    "Main Counter / Billing" | "Repair & Service" | "Accessories Desk" | "Cyber & Xerox"
  >("Main Counter / Billing");
  const [openingGallaCash, setOpeningGallaCash] = useState<string>("");

  const [shiftNotes, setShiftNotes] = useState<string>("");
  const [selectedMonth, setSelectedMonth] = useState<string>(todayStr().slice(0, 7)); // YYYY-MM

  const knownStaffList=[{id:currentUserId,name:currentUser},...(ownerTools?roster.filter(r=>r.id!==currentUserId).map(r=>({id:r.id,name:r.staff_name||r.staff_login_id||r.id})):[])].filter(r=>r.id&&r.name);
  const selected=knownStaffList.find(r=>r.id===selectedStaff);
  const today=todayStr();
  const allRecords=db.staffAttendance||[];
  const visibleRecords=ownerTools?allRecords:allRecords.filter(r=>r.staffId===currentUserId);
  // Filter today's records
  const todayRecords = useMemo(() => {
    return visibleRecords.filter((r) => !r.voidedAt&&(r.date === today||(!r.outTime&&r.status==="Present")));
  }, [allRecords, today,ownerTools,currentUserId]);

  // Filter monthly records
  const monthRecords = useMemo(() => {
    return visibleRecords.filter((r) => r.date.startsWith(selectedMonth));
  }, [allRecords, selectedMonth,ownerTools,currentUserId]);

  const activePunchIn=!selected||!canStartShift(allRecords,selected.id,selected.name,today);
  const handlePunchIn=()=>{
   if(!selected)return;
   try{const cash=optionalCash(openingGallaCash),record:StaffAttendanceRecord={id:uid("att"),staffId:selected.id,staffName:selected.name,date:today,inTime:nowTimeStr(),status:"Present",counterRole,gallaOpeningVerified:cash,notes:shiftNotes.trim(),verifiedByOwner:ownerTools};
   onUpdateDb(prev=>{if(!canStartShift(prev.staffAttendance||[],selected.id,selected.name,today))throw Error("Existing shift or leave must be resolved first.");return {...prev,staffAttendance:[record,...(prev.staffAttendance||[])]};});
   setOpeningGallaCash("");setShiftNotes("");showToast("Shift recorded locally; check sync status.","green");}catch(e){showToast(e instanceof Error?e.message:"Unable to record shift","red");}
  };
  const handlePunchOut=(id:string,cash:string)=>{
   try{onUpdateDb(prev=>{const records=prev.staffAttendance||[];const r=records.find(x=>x.id===id);if(!r||(!ownerTools&&r.staffId!==currentUserId))throw Error("Not authorized");if(r.date!==today)throw Error("Prior-day open shift needs owner correction; do not invent a closing time.");return {...prev,staffAttendance:closeAttendance(records,id,cash,nowTimeStr(),shiftNotes,ownerTools)};});setShiftNotes("");showToast("Handover recorded locally; check sync status.","green");}catch(e){showToast(e instanceof Error?e.message:"Handover failed","red");}
  };
  const handleMarkStatus=(staff:string,status:"Leave"|"Half-Day")=>{
   if(!ownerTools||!selected||staff!==selected.id)return;
   try{const record:StaffAttendanceRecord={id:uid("att"),staffId:selected.id,staffName:selected.name,date:today,inTime:"—",outTime:"—",status,notes:status,verifiedByOwner:true};
   onUpdateDb(prev=>{const records=prev.staffAttendance||[];if(records.some(r=>!r.voidedAt&&(r.staffId?r.staffId===selected.id:r.staffName===selected.name)&&(r.date===today||(!r.outTime&&r.status==="Present"))))throw Error("Existing attendance must be reviewed before marking leave.");return {...prev,staffAttendance:[record,...records]};});showToast("Attendance status recorded locally.","green");}catch(e){showToast(e instanceof Error?e.message:"Status failed","red");}
  };
  const handleDeleteRecord=(id:string)=>{
   if(!ownerTools)return;const reason=window.prompt("Reason for voiding this attendance record (history is retained):");if(!reason?.trim())return;
   onUpdateDb(prev=>({...prev,staffAttendance:(prev.staffAttendance||[]).map(r=>r.id===id&&!r.voidedAt?{...r,voidedAt:new Date().toISOString(),voidReason:reason.trim()}:r)}));showToast("Attendance void recorded; history retained.","amber");
  };

  return (
    <div style={{ maxWidth: "1200px", margin: "0 auto" }}>
      {/* Header */}
      <div className="section" style={{ marginBottom: "16px" }}>
        <div className="section-head" style={{ marginBottom: "12px" }}>
          <div>
            <h2 style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "19px", margin: 0 }}>
              <Clock size={22} style={{ color: "var(--brand)" }} />
              Digital Staff Attendance &amp; Counter Login Timings
            </h2>
            <p className="hint" style={{ marginTop: "4px", margin: 0 }}>
              Track daily staff punch-in / punch-out times, counter assignments, and galla cash handover checkpoints.
            </p>
          </div>

          <div style={{ display: "flex", gap: "8px" }}>
            {storeId&&<button type="button" className="btn sm" onClick={()=>document.getElementById("staff-work-records")?.scrollIntoView({block:"start"})}>Leave and payroll</button>}
            <span style={{ fontSize: "13px", fontWeight: 800, color: "var(--brand)", background: "var(--blue-light)", padding: "6px 12px", borderRadius: "999px" }}>
              📅 Today: {today}
            </span>
          </div>
        </div>

        {/* Punch In/Out Console */}
        <div className="grid cols-3" style={{ gap: "16px", alignItems: "flex-start", marginTop: "14px" }}>
          {/* Card 1: Punch In Console */}
          <div style={{ background: "var(--card)", padding: "16px", borderRadius: "12px", border: "1px solid var(--line)" }}>
            <h3 style={{ fontSize: "15px", fontWeight: 800, margin: "0 0 12px 0", display: "flex", alignItems: "center", gap: "6px", color: "var(--ink)" }}>
              <LogIn size={16} style={{ color: "var(--green)" }} />
              Staff Punch-In &amp; Shift Login
            </h3>

            <div className="field" style={{ marginBottom: "10px" }}>
              <label>Select Staff Member</label>
              <select value={selectedStaff} onChange={(e) => setSelectedStaff(e.target.value)}>
                {knownStaffList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {rosterError&&<p role="alert" className="hint">{rosterError}</p>}
            <div className="field" style={{ marginBottom: "10px" }}>
              <label>Assigned Counter / Role</label>
              <select value={counterRole} onChange={(e) => setCounterRole(e.target.value as any)}>
                <option value="Main Counter / Billing">Main Counter / Billing</option>
                <option value="Repair & Service">Repair &amp; Service Lab</option>
                <option value="Accessories Desk">Accessories Desk</option>
                <option value="Cyber & Xerox">Cyber &amp; Xerox Desk</option>
              </select>
            </div>

            <div className="field" style={{ marginBottom: "10px" }}>
              <label>Opening Cash In Drawer (₹ Optional)</label>
              <input
                type="number"
                placeholder="e.g. 2000"
                value={openingGallaCash}
                onChange={(e) => setOpeningGallaCash(e.target.value)}
              />
            </div>

            <div className="field" style={{ marginBottom: "14px" }}>
              <label>Shift Notes</label>
              <input
                placeholder="e.g. On-time, opening shop key with Suresh"
                maxLength={1000} value={shiftNotes}
                onChange={(e) => setShiftNotes(e.target.value)}
              />
            </div>

            <div style={{ display: "flex", gap: "8px" }}>
              <button
                className="btn primary"
                style={{ flex: 1, justifyContent: "center" }}
                onClick={handlePunchIn}
                disabled={!!activePunchIn}
              >
                <LogIn size={15} /> Punch In Now
              </button>

              <button
                className="btn ghost sm"
                disabled={!ownerTools||!selected}
                onClick={() => handleMarkStatus(selectedStaff, "Leave")}
                title="Mark Leave"
              >
                Mark Leave
              </button>
            </div>
          </div>

          {/* Card 2: Today's Active Counter Shift Status */}
          <div style={{ gridColumn: "span 2", background: "var(--card)", padding: "16px", borderRadius: "12px", border: "1px solid var(--line)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <h3 style={{ fontSize: "15px", fontWeight: 800, margin: 0, display: "flex", alignItems: "center", gap: "6px" }}>
                <Users size={16} style={{ color: "var(--blue)" }} />
                Today's On-Duty Staff ({todayRecords.length})
              </h3>
            </div>

            {todayRecords.length === 0 ? (
              <div className="empty" style={{ padding: "30px" }}>
                No staff punched in yet today ({today}). Use the punch-in console on the left to start morning shifts.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {todayRecords.map((rec) => {
                  const isOnDuty = !rec.outTime && rec.status === "Present";
                  return (
                    <div
                      key={rec.id}
                      style={{
                        padding: "12px 14px",
                        borderRadius: "10px",
                        border: "1px solid var(--line)",
                        background: isOnDuty ? "rgba(16, 185, 129, 0.05)" : "var(--paper)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ fontWeight: 800, fontSize: "14px" }}>{rec.staffName}</span>
                          <span
                            style={{
                              fontSize: "10.5px",
                              fontWeight: 800,
                              padding: "2px 8px",
                              borderRadius: "999px",
                              background: isOnDuty ? "#10b98122" : "#6b728022",
                              color: isOnDuty ? "#047857" : "#4b5563",
                            }}
                          >
                            {isOnDuty ? "🟢 On Duty" : `🏁 ${rec.status}`}
                          </span>
                          <span className="hint" style={{ fontSize: "11px" }}>
                            Desk: <b>{rec.counterRole || "General"}</b>
                          </span>
                        </div>

                        <div style={{ fontSize: "12px", color: "var(--ink-soft)", marginTop: "4px" }}>
                          ⏰ In: <b>{rec.inTime}</b> {rec.outTime && `• Out: ${rec.outTime}`}
                          {rec.gallaOpeningVerified !== undefined && ` • Opening Galla: ${inr(rec.gallaOpeningVerified)}`}
                          {rec.gallaClosingHandover !== undefined && ` • Handover Galla: ${inr(rec.gallaClosingHandover)}`}
                        </div>

                        {rec.staffHandoverNote && <div className="hint">Handover · {rec.staffHandoverNote}</div>}
                        {rec.notes && (
                          <div style={{ fontSize: "11px", color: "var(--ink-soft)", marginTop: "2px", fontStyle: "italic" }}>
                            "{rec.notes}"
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", gap: "6px" }}>
                        {isOnDuty && (
                          <button
                            className="btn sm primary"
                            style={{ fontSize: "12px", padding: "4px 10px" }}
                            onClick={() => {
                              const cash = prompt("Enter Closing Handover Cash in Galla (₹), blank if unknown:", "");
                              if (cash !== null) {
                                handlePunchOut(rec.id,cash);
                              }
                            }}
                          >
                            <LogOut size={13} /> Punch Out / Handover
                          </button>
                        )}
                        <button
                          className="btn ghost sm"
                          style={{ padding: "4px 8px" }}
                          disabled={!ownerTools}
                          onClick={() => handleDeleteRecord(rec.id)}
                          title="Void Log (retains history)"
                        >
                          <Trash2 size={13} style={{ color: "var(--red)" }} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Monthly History & Audit Log */}
      <div className="section">
        <div className="section-head">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <h2>Monthly Attendance Log &amp; Shift Register</h2>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              style={{ padding: "4px 8px", fontSize: "13px", borderRadius: "6px", border: "1px solid var(--line)" }}
            />
          </div>
          <span className="hint">{monthRecords.length} shifts recorded in {selectedMonth}</span>
        </div>

        {monthRecords.length === 0 ? (
          <div className="empty" style={{ padding: "30px" }}>
            No attendance records found for {selectedMonth}.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Staff Name</th>
                  <th>Counter Desk</th>
                  <th>Punch In</th>
                  <th>Punch Out</th>
                  <th>Opening Galla</th>
                  <th>Handover Galla</th>
                  <th>Status</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {monthRecords.map((r) => (
                  <tr key={r.id}>
                    <td><b>{r.date}</b></td>
                    <td>{r.staffName}</td>
                    <td>{r.counterRole || "—"}</td>
                    <td><b>{r.inTime}</b></td>
                    <td>{r.outTime || <span style={{ color: "var(--green)" }}>Active</span>}</td>
                    <td>{r.gallaOpeningVerified!==undefined ? inr(r.gallaOpeningVerified) : "—"}</td>
                    <td>{r.gallaClosingHandover!==undefined ? inr(r.gallaClosingHandover) : "—"}</td>
                    <td>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 800,
                          padding: "2px 6px",
                          borderRadius: "6px",
                          background: r.status === "Present" || r.status === "Handover Completed" ? "#10b98122" : "#f59e0b22",
                          color: r.status === "Present" || r.status === "Handover Completed" ? "#047857" : "#b45309",
                        }}
                      >
                        {r.voidedAt?"Voided":r.status}
                      </span>
                    </td>
                    <td className="hint" style={{ fontSize: "11.5px" }}>{r.notes || "—"}{r.staffHandoverNote && " | Handover: "+r.staffHandoverNote}{r.voidedAt?" | Void: "+r.voidReason:""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {storeId&&<StaffWorkRecords ownerTools={ownerTools} roster={roster} currentUserId={currentUserId} storeId={storeId}/>}
    </div>
  );
};
