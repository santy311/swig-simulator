import { setManager } from "../app/roles.ts";
import { type OpenWallet, useSimulator } from "../app/store.ts";
import type { RoleView } from "../swig/wallet.ts";
import { RoleSelect } from "./Fields.tsx";

function mayManage(role: RoleView): boolean {
  return role.permissions.some(
    ({ permission }) => permission.kind === "all" || permission.kind === "manageAuthority",
  );
}

/** Who approves a change. Only a question once somebody besides the owner manages roles. */
export function Signer({ wallet }: { readonly wallet: OpenWallet }) {
  const managerId = useSimulator((state) => state.managerId);
  if (wallet.view.roles.filter(mayManage).length < 2) return null;
  return (
    <span className="signer">
      signed by{" "}
      <RoleSelect label="Signed by" wallet={wallet} value={managerId} onChange={setManager} />
    </span>
  );
}
