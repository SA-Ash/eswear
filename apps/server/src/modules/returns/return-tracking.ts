/** Lets the tracking webhook hand reverse-pickup updates to returns (T14) without a module cycle. */
export interface ReturnTracking {
  /** True if the AWB belonged to a return pickup. */
  applyTracking(awb: string, courierStatus: string): Promise<boolean>;
}

export const RETURN_TRACKING = Symbol("RETURN_TRACKING");
