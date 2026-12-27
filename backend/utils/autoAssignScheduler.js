// FixAtDoor — Server-Side 2-Hour Automatic Fallback Assignment Scheduler
// Uses atomic MongoDB conditional transitions so it is safe across restarts & multiple instances.
const Booking = require('../../database/models/Booking');
const User = require('../../database/models/User');
const { findEligibleNearbyTechnicians } = require('./geoMatching');
const { createNotification } = require('./notifications');

let schedulerTimer = null;

async function notifyAdmins({ title, message }) {
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id');
  await Promise.all(
    admins.map((a) =>
      createNotification({
        recipient: a._id,
        type: 'system',
        title,
        message,
      })
    )
  );
}

/**
 * Finds all bookings whose 2-hour acceptance window has expired (`autoAssignDeadline <= now`)
 * and atomically claims & assigns the best eligible nearby technician (or marks NO_TECHNICIAN_AVAILABLE).
 */
async function processExpiredBookingRequests(now = new Date()) {
  const expiredIds = await Booking.find({
    assignmentStatus: 'WAITING_FOR_TECHNICIAN',
    autoAssignDeadline: { $lte: now },
    technician: null,
  })
    .select('_id')
    .limit(50);

  const results = [];

  for (const row of expiredIds) {
    // Atomic lock: only ONE worker/instance can transition WAITING_FOR_TECHNICIAN -> PROCESSING_AUTO_ASSIGN
    const claimed = await Booking.findOneAndUpdate(
      {
        _id: row._id,
        assignmentStatus: 'WAITING_FOR_TECHNICIAN',
        technician: null,
      },
      { $set: { assignmentStatus: 'PROCESSING_AUTO_ASSIGN' } },
      { new: true }
    ).populate('device');

    if (!claimed) continue;

    try {
      const excludedIds = (claimed.rejectedBy || []).map((r) => r.technician);
      const candidates = await findEligibleNearbyTechnicians(claimed, claimed.device, {
        excludeTechIds: excludedIds,
      });

      if (candidates.length > 0) {
        const best = candidates[0];
        const techUser = best.profile.user;
        const assignedAt = new Date();

        claimed.technician = techUser._id;
        claimed.assignmentMode = 'auto_fallback';
        claimed.assignmentStatus = 'AUTO_ASSIGNED';
        claimed.assignedAt = assignedAt;
        claimed.assignmentAcknowledged = false;
        const prevStatus = claimed.status;
        claimed.status = 'Technician Assigned';
        claimed.statusHistory.push({
          previousStatus: prevStatus,
          newStatus: 'Technician Assigned',
          updatedBy: techUser._id,
          updatedAt: assignedAt,
          notes: `Auto-assigned after 2-hour acceptance timeout${best.distanceKm !== null ? ` (${best.distanceKm} km away)` : ''}`,
          notificationSent: true,
        });
        await claimed.save();

        await Promise.all([
          createNotification({
            recipient: techUser._id,
            type: 'assignment',
            title: `Auto-Assigned Job — Acknowledgment Required (${claimed.bookingNumber})`,
            message: `You were automatically assigned ${claimed.device?.brand || ''} ${claimed.device?.model || ''} (${claimed.serviceCategory}) on ${claimed.appointmentDate} (${claimed.timeSlot}). Please acknowledge this assignment.`,
          }),
          createNotification({
            recipient: claimed.customer,
            type: 'repair',
            title: `Technician Assigned (${claimed.bookingNumber})`,
            message: `${techUser.name} has been automatically assigned to your repair request and will coordinate collection.`,
          }),
          notifyAdmins({
            title: `2-Hour Fallback Assigned (${claimed.bookingNumber})`,
            message: `Booking ${claimed.bookingNumber} was auto-assigned to ${techUser.name} after the 2-hour window.`,
          }),
        ]);

        results.push({ bookingId: claimed._id, outcome: 'AUTO_ASSIGNED', technicianId: techUser._id });
      } else {
        const prevStatus = claimed.status;
        claimed.assignmentStatus = 'NO_TECHNICIAN_AVAILABLE';
        claimed.status = 'No Technician Available';
        claimed.exceptionReason = 'No eligible verified technician available after 2-hour acceptance window';
        claimed.statusHistory.push({
          previousStatus: prevStatus,
          newStatus: 'No Technician Available',
          updatedBy: claimed.customer,
          updatedAt: new Date(),
          notes: 'No eligible verified technician available within coverage after 2 hours',
          notificationSent: true,
        });
        await claimed.save();

        await Promise.all([
          createNotification({
            recipient: claimed.customer,
            type: 'system',
            title: `No Technician Available Yet (${claimed.bookingNumber})`,
            message: 'No nearby technician accepted within 2 hours. Our operations team has been notified to assign a specialist.',
          }),
          notifyAdmins({
            title: `Manual Assignment Needed (${claimed.bookingNumber})`,
            message: `No eligible technician was available for ${claimed.bookingNumber} after the 2-hour window.`,
          }),
        ]);

        results.push({ bookingId: claimed._id, outcome: 'NO_TECHNICIAN_AVAILABLE' });
      }
    } catch (err) {
      // Release lock on unexpected error so it can be retried
      await Booking.updateOne(
        { _id: claimed._id, assignmentStatus: 'PROCESSING_AUTO_ASSIGN' },
        { $set: { assignmentStatus: 'WAITING_FOR_TECHNICIAN' } }
      );
      console.error('Auto-assign error for booking', claimed._id, err.message);
    }
  }

  return results;
}

function startAutoAssignScheduler(intervalMs = 60 * 1000) {
  if (schedulerTimer) return;
  // Run shortly after boot to catch any requests that expired while server was restarting
  setTimeout(() => {
    processExpiredBookingRequests().catch((err) => console.error('Initial auto-assign check failed:', err.message));
  }, 5000).unref();

  schedulerTimer = setInterval(() => {
    processExpiredBookingRequests().catch((err) => console.error('Scheduled auto-assign check failed:', err.message));
  }, intervalMs);
  if (schedulerTimer.unref) schedulerTimer.unref();
}

module.exports = { processExpiredBookingRequests, startAutoAssignScheduler, notifyAdmins };
