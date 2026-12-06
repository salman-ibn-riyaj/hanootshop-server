export interface CourierProvider {
  createShipment(order: { id: string; orderNo: string }): Promise<{ trackingId: string }>;
  track(trackingId: string): Promise<{ status: string }>;
  cancel(trackingId: string): Promise<{ success: boolean }>;
}

export const mockCourierProvider: CourierProvider = {
  async createShipment(order) { return { trackingId: `MOCK-${order.orderNo}` }; },
  async track(trackingId) { return { status: trackingId ? "In transit" : "Unknown" }; },
  async cancel() { return { success: true }; },
};
