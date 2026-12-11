
export interface ProviderUserData {
  id_provider_user?: number;
  id_provider?: number;
  id_provider_role?: number;
  name_provider_role?: string;
  name_provider_user?: string;
  status_provider_user?: string;
}

export const getProviderUserData = ():
  ProviderUserData | null => {
  try {
    const rawData = localStorage.getItem(
      "provider_user_data"
    );

    if (!rawData) {
      return null;
    }

    const parsed = JSON.parse(rawData);

    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      return null;
    }

    return parsed as ProviderUserData;
  } catch (error) {
    console.error(
      "[PROVIDER ACCESS] Gagal membaca data provider:",
      error
    );

    return null;
  }
};

export const getProviderRole = (): string => {
  const user = getProviderUserData();

  return String(user?.name_provider_role ?? "")
    .trim()
    .toUpperCase();
};

export const isFrontOfficeProvider = (): boolean => {
  return getProviderRole() === "FRONT_OFFICE";
};

export const isFinanceProvider = (): boolean => {
  return getProviderRole() === "FINANCE";
};

export const canAccessProviderSettlement = (): boolean => {
  return isFinanceProvider();
};
