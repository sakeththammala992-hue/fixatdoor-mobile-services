const Wallet = require('../../database/models/Wallet');
const WalletTransaction = require('../../database/models/WalletTransaction');
const Booking = require('../../database/models/Booking');
const Invoice = require('../../database/models/Invoice');

const DEFAULT_COMMISSION_PERCENT = Number(process.env.PLATFORM_COMMISSION_PERCENT || 15);

/**
 * Get or create the wallet document for a technician.
 */
async function getOrCreateWallet(technicianId) {
    let wallet = await Wallet.findOne({ technician: technicianId });
    if (!wallet) {
        wallet = await Wallet.create({ technician: technicianId });
    }
    return wallet;
}

/**
 * Compute technician earnings breakdown from an invoice.
 * Parts cost is reimbursed/separated; platform commission applies to labour + inspection/other service charges.
 */
function calculateEarningsBreakdown(invoice, commissionPercent = DEFAULT_COMMISSION_PERCENT) {
    const customerInvoiceTotal = Number(invoice.totalAmount || 0);
    const partsCost = Number(invoice.partsTotal || 0);
    const labourEarningsRaw = Number(invoice.labourCharges || 0);
    const otherServiceEarningsRaw = Number(invoice.inspectionCharges || 0) + Number(invoice.additionalTotal || 0);
    const serviceBase = Math.max(0, labourEarningsRaw + otherServiceEarningsRaw);

    const pct = Math.min(100, Math.max(0, Number(commissionPercent)));
    const platformCommission = Math.round((serviceBase * pct) / 100);
    const netServiceEarnings = Math.max(0, serviceBase - platformCommission);
    const labourShare = serviceBase > 0 ? Math.round((labourEarningsRaw / serviceBase) * netServiceEarnings) : 0;
    const otherApprovedEarnings = Math.max(0, netServiceEarnings - labourShare);
    const technicianPayable = Math.max(0, partsCost + netServiceEarnings);

    return {
        customerInvoiceTotal,
        partsCost,
        labourEarnings: labourShare,
        otherApprovedEarnings,
        platformCommission,
        commissionPercent: pct,
        technicianPayable
    };
}

/**
 * Idempotently credit technician wallet after verified payment + delivery (or payment settlement).
 * Uses unique referenceKey `credit:<bookingId>` to guarantee no duplicate credits.
 */
async function creditTechnicianWalletForBooking({ bookingId, invoiceId, paymentId = null, bucket = 'available' }) {
    const booking = await Booking.findById(bookingId);
    if (!booking || !booking.technician) {
        throw new Error('Booking or assigned technician not found for wallet credit');
    }

    const invoice = invoiceId
        ? await Invoice.findById(invoiceId)
        : await Invoice.findOne({ booking: bookingId });
    if (!invoice) {
        throw new Error('Invoice not found for wallet credit');
    }

    const referenceKey = `credit:${booking._id.toString()}`;
    const existingTx = await WalletTransaction.findOne({ referenceKey });
    if (existingTx) {
        const wallet = await getOrCreateWallet(booking.technician);
        return { wallet, transaction: existingTx, duplicate: true };
    }

    const wallet = await getOrCreateWallet(booking.technician);
    const breakdown = calculateEarningsBreakdown(invoice);
    const creditAmount = breakdown.technicianPayable;

    try {
        const tx = await WalletTransaction.create({
            wallet: wallet._id,
            technician: booking.technician,
            booking: booking._id,
            invoice: invoice._id,
            payment: paymentId || undefined,
            bookingNumber: booking.bookingNumber,
            referenceKey,
            type: 'credit',
            bucket,
            amount: creditAmount,
            customerInvoiceTotal: breakdown.customerInvoiceTotal,
            partsCost: breakdown.partsCost,
            labourEarnings: breakdown.labourEarnings,
            otherApprovedEarnings: breakdown.otherApprovedEarnings,
            platformCommission: breakdown.platformCommission,
            commissionPercent: breakdown.commissionPercent,
            description: `Earnings credited for booking ${booking.bookingNumber} (Invoice ${invoice.invoiceNumber})`
        });

        const incFields = {
            totalEarnings: creditAmount,
            completedJobs: 1
        };
        if (bucket === 'pending') {
            incFields.pendingBalance = creditAmount;
        } else {
            incFields.availableBalance = creditAmount;
        }

        const updatedWallet = await Wallet.findByIdAndUpdate(
            wallet._id,
            { $inc: incFields },
            { new: true }
        );

        return { wallet: updatedWallet, transaction: tx, duplicate: false };
    } catch (err) {
        if (err && err.code === 11000) {
            const tx = await WalletTransaction.findOne({ referenceKey });
            const latestWallet = await getOrCreateWallet(booking.technician);
            return { wallet: latestWallet, transaction: tx, duplicate: true };
        }
        throw err;
    }
}

/**
 * Idempotently debit technician wallet when a paid booking is refunded.
 */
async function debitWalletForRefund({ bookingId, paymentId, amount, reason = 'Payment refunded' }) {
    const booking = await Booking.findById(bookingId);
    if (!booking || !booking.technician) return null;

    const creditTx = await WalletTransaction.findOne({ referenceKey: `credit:${booking._id.toString()}` });
    if (!creditTx) return null;

    const referenceKey = `refund:${paymentId.toString()}`;
    const existingDebit = await WalletTransaction.findOne({ referenceKey });
    if (existingDebit) {
        const wallet = await getOrCreateWallet(booking.technician);
        return { wallet, transaction: existingDebit, duplicate: true };
    }

    const wallet = await getOrCreateWallet(booking.technician);
    const debitAmount = Math.min(creditTx.amount, Number(amount || creditTx.amount));

    try {
        const tx = await WalletTransaction.create({
            wallet: wallet._id,
            technician: booking.technician,
            booking: booking._id,
            invoice: creditTx.invoice,
            payment: paymentId,
            bookingNumber: booking.bookingNumber,
            referenceKey,
            type: 'refund_adjustment',
            bucket: creditTx.bucket,
            amount: debitAmount,
            description: `${reason} for booking ${booking.bookingNumber}`
        });

        const decFields = { totalEarnings: -debitAmount };
        if (creditTx.bucket === 'pending') {
            decFields.pendingBalance = -debitAmount;
        } else {
            decFields.availableBalance = -debitAmount;
        }

        const updatedWallet = await Wallet.findByIdAndUpdate(
            wallet._id,
            { $inc: decFields },
            { new: true }
        );
        return { wallet: updatedWallet, transaction: tx, duplicate: false };
    } catch (err) {
        if (err && err.code === 11000) {
            const tx = await WalletTransaction.findOne({ referenceKey });
            const latestWallet = await getOrCreateWallet(booking.technician);
            return { wallet: latestWallet, transaction: tx, duplicate: true };
        }
        throw err;
    }
}

module.exports = {
    DEFAULT_COMMISSION_PERCENT,
    getOrCreateWallet,
    calculateEarningsBreakdown,
    creditTechnicianWalletForBooking,
    debitWalletForRefund
};
