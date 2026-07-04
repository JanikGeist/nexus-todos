export interface Identity {
  userId: string;
  email: string;
  username: string;
  roles: string[];
}

export function isAdmin(identity: Identity): boolean {
  return identity.roles.includes("ROLE_ADMIN");
}

export function parseRolesHeader(header: string): string[] {
  const trimmed = header.trim();
  if (trimmed === "" || trimmed === "[]") return [];

  const json: unknown = (() => {
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  })();
  if (Array.isArray(json)) {
    return filterRoles((json as unknown[]).map(String));
  }

  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    const inner = trimmed.slice(1, -1);
    return filterRoles(inner.split(/[\s,]+/).map((s) => s.trim()));
  }

  return filterRoles(trimmed.split(",").map((s) => s.trim()));
}

function filterRoles(roles: string[]): string[] {
  // oauth2-proxy prefixes Keycloak realm roles with "role:" in the groups header.
  return roles
    .map((r) => (r.startsWith("role:") ? r.slice(5) : r))
    .filter((r) => r.startsWith("ROLE_"));
}
