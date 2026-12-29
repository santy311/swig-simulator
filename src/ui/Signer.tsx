import { mayManage } from "../app/limits.ts";
import { setManager } from "../app/roles.ts";
import { type OpenWallet, signerOf, useSimulator } from "../app/store.ts";
import { RoleSelect } from "./Fields.tsx";

/** Who approves a change. Only a question once somebody besides the owner manages roles. */
export function Signer({ wallet }: { readonly wallet: OpenWallet }) {
  const managerId = useSimulator((state) => state.managerId);
  const managers = wallet.view.roles.filter(mayManage).map((role) => role.id);
  if (managers.length < 2) return null;
  const roles = wallet.saved.roles.filter((role) => managers.includes(role.id));
  return (
    <span className="signer">
      signed by{" "}
      <RoleSelect
        label="Signed by"
        wallet={{ ...wallet, saved: { ...wallet.saved, roles } }}
        value={signerOf(wallet, managerId)}
        onChange={setManager}
      />
    </span>
  );
}
