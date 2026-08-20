/** Returns true only when a source belongs to one of a roster person's fixed primary channels. */
export function isApprovedPrimarySource(value, person) {
  let candidate;
  try { candidate = new URL(value); } catch { return false; }
  if (candidate.protocol !== "https:") return false;
  return Object.values(person?.primary ?? {}).some((primaryValue) => {
    const primary = new URL(primaryValue);
    if (candidate.hostname.toLowerCase() !== primary.hostname.toLowerCase()) return false;
    if (["x.com", "twitter.com", "github.com"].includes(primary.hostname.toLowerCase())) {
      const expectedAccount = primary.pathname.split("/").filter(Boolean)[0]?.toLowerCase();
      const actualAccount = candidate.pathname.split("/").filter(Boolean)[0]?.toLowerCase();
      return Boolean(expectedAccount && actualAccount === expectedAccount);
    }
    const primaryPath = primary.pathname.replace(/\/$/, "");
    if (primaryPath && primaryPath !== "/") {
      const candidatePath = candidate.pathname.replace(/\/$/, "");
      return candidatePath === primaryPath || candidatePath.startsWith(`${primaryPath}/`);
    }
    return true;
  });
}
