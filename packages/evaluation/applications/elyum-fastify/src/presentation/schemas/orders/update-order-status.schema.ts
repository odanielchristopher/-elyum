import z from 'zod';

export const updateOrderStatusSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('confirmed'),
    cancellation: z.undefined().optional(),
  }),
  z.object({
    status: z.literal('cancelled'),
    cancellation: z.object({ reason: z.string().trim().min(10).max(200) }),
  }),
]);

export type UpdateOrderStatusDto = z.infer<typeof updateOrderStatusSchema>;
