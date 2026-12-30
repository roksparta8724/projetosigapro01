import { useEffect } from "react";
import { listRemoteMunicipalStaffAssignments } from "@/integrations/backend/platform";
import { useScopedSilentResource } from "@/hooks/useScopedSilentResource";
import { boundedMunicipalMenuRead } from "@/lib/municipalMenuReadTimeout";
import { getMunicipalAssignmentForAccount, isSwitchableMunicipalStaffRole, type MunicipalStaffAssignment } from "@/lib/municipalStaffAssignments";
import { getSessionLandingPath, roleLabels, type SessionUser } from "@/lib/platform";
import { preloadLoginLanding } from "@/lib/loginLandingAccess";

export type MunicipalDepartmentMenuResult = {
  rows: MunicipalStaffAssignment[];
  status: "idle" | "loading" | "ready" | "error";
};

/** Read the authorized list in the persistent portal, not inside the lazily
 * mounted dropdown. The same verified snapshot serves desktop and mobile. */
export function useMunicipalDepartmentMenu(session: SessionUser, authenticated: boolean): MunicipalDepartmentMenuResult {
  const municipalityId = session.municipalityId || session.tenantId || "";
  const enabled = authenticated && Boolean(session.id && session.id !== "unknown" && municipalityId) &&
    session.accountStatus === "active" &&
    (isSwitchableMunicipalStaffRole(session.role) || session.role === "prefeitura_supervisor");
  const key = enabled ? JSON.stringify(["account-departments-v282",session.id,municipalityId,session.role,session.department]) : null;
  const resource = useScopedSilentResource(key, async () => {
    const all = await boundedMunicipalMenuRead(listRemoteMunicipalStaffAssignments());
    const scoped = getMunicipalAssignmentForAccount(all, session.id, municipalityId);
    const paths = [...new Set(scoped.map(assignment => getSessionLandingPath({
      ...session, role:assignment.role, department:assignment.departmentName,title:roleLabels[assignment.role],
    })))];
    // Preparing JS bundles does not activate a role or load another unit's data.
    void Promise.allSettled(paths.map(preloadLoginLanding));
    return scoped;
  }, 60000, 0);
  const refresh = resource.refresh;
  useEffect(() => {
    if (!enabled) return;
    const organizationChanged = (event: Event) => {
      const target = (event as CustomEvent<{municipalityId?:string}>).detail?.municipalityId;
      if (!target || target === municipalityId) void refresh();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === "sigapro:municipal-organogram:revision:" + municipalityId ||
          event.key === "sigapro:municipal-leadership:revision:" + municipalityId) void refresh();
    };
    window.addEventListener("sigapro:municipal-organogram-updated",organizationChanged);
    window.addEventListener("sigapro:municipal-authority-updated",organizationChanged);
    window.addEventListener("sigapro:registry-department-links-updated",organizationChanged);
    window.addEventListener("storage",onStorage);
    return () => {
      window.removeEventListener("sigapro:municipal-organogram-updated",organizationChanged);
      window.removeEventListener("sigapro:municipal-authority-updated",organizationChanged);
      window.removeEventListener("sigapro:registry-department-links-updated",organizationChanged);
      window.removeEventListener("storage",onStorage);
    };
  }, [enabled,municipalityId,refresh]);
  if (!enabled) return {rows:[],status:"idle"};
  // Do not keep an actionable old authorization after a failed verification.
  if (resource.error) return {rows:[],status:"error"};
  return resource.confirmed && resource.data ? {rows:resource.data,status:"ready"} : {rows:[],status:"loading"};
}
