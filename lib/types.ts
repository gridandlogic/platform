export type Theme = 'black' | 'white';
export type Role = 'super_admin' | 'admin' | 'manager' | 'client';
export type Profile = {
  id: string;
  full_name: string;
  avatar_url: string | null;
  theme: Theme;
  role: Role;
  is_active: boolean;
};

export const roleLabel: Record<Role, string> = {
  super_admin: 'Super admin',
  admin: 'Admin',
  manager: 'Manager',
  client: 'Client',
};
