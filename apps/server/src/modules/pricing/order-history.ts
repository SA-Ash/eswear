/**
 * How many orders a customer has placed (paid or COD-confirmed). Used for
 * first-order-only coupons. Provided by OrdersService (OrdersModule).
 */
export interface OrderHistory {
  placedOrderCount(userId: string): Promise<number>;
}

export const ORDER_HISTORY = Symbol("ORDER_HISTORY");
