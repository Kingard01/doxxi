
export const DoxxiErrorCode = {
  InvalidPeriod: 6000,
  InvalidCurrency: 6001,
  InvalidCounts: 6002,
  InvalidHash: 6003,
  InvalidPrice: 6004,
  InvalidPaymentConfig: 6005,
  Unauthorized: 6006,
  AlreadyRevoked: 6007,
  InvalidMint: 6008,
  InvalidUserAta: 6009,
  InvalidReceiverAta: 6010,
  InsufficientBalance: 6011,
  WrongTreasury: 6012
};

export type DoxxiErrorName = keyof typeof DoxxiErrorCode;
