import z from 'zod';

export const updateOrderStatusSchema = z
  .object({
    status: z.enum(['confirmed', 'cancelled']),
    cancellation: z
      .object({ reason: z.string().trim().min(10).max(200) })
      .optional(),
  })
  .superRefine((input, context) => {
    if (input.status === 'cancelled' && input.cancellation === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['cancellation'],
        message: 'Cancellation reason is required.',
      });
    }
    if (input.status === 'confirmed' && input.cancellation !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['cancellation'],
        message: 'Cancellation is forbidden when confirming.',
      });
    }
  });

export type UpdateOrderStatusDto = z.infer<typeof updateOrderStatusSchema>;
