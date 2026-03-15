import asyncHandler from "../utils/asyncHanlder";
import type { Request, Response } from "express";
import prisma from "../config/prisma.db";

// ✅ CREATE LOAN — Direct (bina bill ke)
const createLoan = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const {
      customerId,
      totalAmount,
      dueDate,
      notes,
      method = "CASH",
    } = req.body;

    // Validation
    if (!customerId || !totalAmount) {
      res.status(400).json({
        success: false,
        message: "customerId aur totalAmount zaroori hain",
      });
      return;
    }

    // Customer exist karta hai?
    const customer = await prisma.customer.findUnique({
      where: { id: customerId as string },
    });
    if (!customer) {
      res.status(404).json({
        success: false,
        message: "گراهڪ نه مليو",
      });
      return;
    }

    const loan = await prisma.loan.create({
      data: {
        customerId,
        totalAmount,
        paidAmount: 0,
        remainingAmount: totalAmount,
        dueDate: dueDate ? new Date(dueDate) : null,
        notes: notes || null,
        status: "ACTIVE",
      },
      include: {
        customer: {
          select: { id: true, name: true, phone: true },
        },
        loanPayments: true,
      },
    });

    res.status(201).json({
      success: true,
      message: "قرض ڪاميابيءَ سان ٺهي ويو",
      data: loan,
    });
  },
);

// ✅ GET ALL LOANS — filters + pagination
const getAllLoans = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const {
      search,
      status,
      customerId,
      overdue,
      page = "1",
      limit = "10",
      sortBy = "createdAt",
      order = "desc",
    } = req.query as {
      search?: string;
      status?: string;
      customerId?: string;
      overdue?: string;
      page?: string;
      limit?: string;
      sortBy?: string;
      order?: string;
    };

    const pageNumber = parseInt(page);
    const limitNumber = parseInt(limit);
    const skip = (pageNumber - 1) * limitNumber;

    const where: any = {};

    // Status filter
    if (status) where.status = status;

    // Specific customer ke loans
    if (customerId) where.customerId = customerId;

    // Overdue loans — due date nikal gayi aur abhi bhi active
    if (overdue === "true") {
      where.dueDate = { lt: new Date() };
      where.status = { in: ["ACTIVE", "PARTIAL"] };
    }

    // Search — customer name ya phone se
    if (search) {
      where.customer = {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { phone: { contains: search, mode: "insensitive" } },
        ],
      };
    }

    const total = await prisma.loan.count({ where });

    const loans = await prisma.loan.findMany({
      where,
      orderBy: { [sortBy]: order as "asc" | "desc" },
      skip,
      take: limitNumber,
      include: {
        customer: {
          select: { id: true, name: true, phone: true, image: true },
        },
        bill: {
          select: { billNumber: true, totalAmount: true },
        },
        loanPayments: {
          orderBy: { paidAt: "desc" },
          take: 3, // last 3 payments
        },
        _count: { select: { loanPayments: true } },
      },
    });

    // ✅ Summary stats
    const summary = await prisma.loan.aggregate({
      where: { status: { in: ["ACTIVE", "PARTIAL"] } },
      _sum: { remainingAmount: true, totalAmount: true },
      _count: { id: true },
    });

    res.status(200).json({
      success: true,
      message: "قرض مليا",
      data: loans,
      summary: {
        totalActiveLoans: summary._count.id,
        totalRemaining: summary._sum.remainingAmount || 0,
        totalLoanAmount: summary._sum.totalAmount || 0,
      },
      pagination: {
        total,
        page: pageNumber,
        limit: limitNumber,
        totalPages: Math.ceil(total / limitNumber),
        hasNextPage: pageNumber < Math.ceil(total / limitNumber),
        hasPrevPage: pageNumber > 1,
      },
    });
  },
);

// ✅ GET ONE LOAN — full details
const getLoanById = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const loan = await prisma.loan.findUnique({
      where: { id: id as string },
      include: {
        customer: true,
        bill: {
          include: {
            items: {
              include: {
                product: {
                  select: { name: true, saleUnit: true },
                },
              },
            },
          },
        },
        loanPayments: {
          orderBy: { paidAt: "desc" },
        },
      },
    });

    if (!loan) {
      res.status(404).json({
        success: false,
        message: "قرض نه مليو",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "قرض مليو",
      data: loan,
    });
  },
);

// ✅ LOAN PAYMENT — customer pay kare
const makeLoanPayment = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const { amount, method = "CASH", notes, receiptUrl } = req.body;

    if (!amount || amount <= 0) {
      res.status(400).json({
        success: false,
        message: "رقم صحيح داخل ڪريو",
      });
      return;
    }

    const loan = await prisma.loan.findUnique({ where: { id: id as string } });

    if (!loan) {
      res.status(404).json({
        success: false,
        message: "قرض نه مليو",
      });
      return;
    }

    if (loan.status === "CLOSED") {
      res.status(400).json({
        success: false,
        message: "هي قرض اڳ ۾ ئي بند ٿي چڪو آهي",
      });
      return;
    }

    if (amount > (loan.remainingAmount || 0)) {
      res.status(400).json({
        success: false,
        message: `رقم وڌيڪ آهي — باقي صرف Rs. ${loan.remainingAmount} آهي`,
      });
      return;
    }

    // ✅ Transaction
    const result = await prisma.$transaction(
      async (tx) => {
        // 1. LoanPayment create karo
        const payment = await tx.loanPayment.create({
          data: {
            loanId: id as string,
            amount,
            method,
            notes: notes || null,
            receiptUrl: receiptUrl || null,
            paidAt: new Date(),
          },
        });

        // 2. Loan update karo
        const newPaidAmount = (loan.paidAmount || 0) + amount;
        const newRemaining = (loan.totalAmount || 0) - newPaidAmount;

        // Status decide karo
        let newStatus: "ACTIVE" | "PARTIAL" | "CLOSED" =
          newRemaining <= 0
            ? "CLOSED"
            : newPaidAmount > 0
              ? "PARTIAL"
              : "ACTIVE";

        const updatedLoan = await tx.loan.update({
          where: { id: id as string },
          data: {
            paidAmount: newPaidAmount,
            remainingAmount: newRemaining <= 0 ? 0 : newRemaining,
            status: newStatus,
          },
          include: {
            customer: {
              select: { id: true, name: true, phone: true },
            },
            loanPayments: {
              orderBy: { paidAt: "desc" },
            },
          },
        });

        return { payment, updatedLoan };
      },
      { timeout: 15000 },
    );

    res.status(200).json({
      success: true,
      message:
        result.updatedLoan.status === "CLOSED"
          ? "🎉 قرض مڪمل ادا ٿي ويو!"
          : `ادائيگي ڪامياب — باقي Rs. ${result.updatedLoan.remainingAmount}`,
      data: result.updatedLoan,
    });
  },
);

// ✅ UPDATE LOAN — dueDate, notes wagera
const updateLoan = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const { dueDate, notes, status } = req.body;

    const loan = await prisma.loan.findUnique({ where: { id: id as string } });
    if (!loan) {
      res.status(404).json({
        success: false,
        message: "قرض نه مليو",
      });
      return;
    }

    const updated = await prisma.loan.update({
      where: { id: id as string },
      data: {
        dueDate: dueDate ? new Date(dueDate) : loan.dueDate,
        notes: notes ?? loan.notes,
        status: status ?? loan.status,
      },
      include: {
        customer: {
          select: { id: true, name: true, phone: true },
        },
      },
    });

    res.status(200).json({
      success: true,
      message: "قرض تازو ٿي ويو",
      data: updated,
    });
  },
);

// ✅ DELETE LOAN
const deleteLoan = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const loan = await prisma.loan.findUnique({
      where: { id: id as string },
      include: { _count: { select: { loanPayments: true } } },
    });

    if (!loan) {
      res.status(404).json({
        success: false,
        message: "قرض نه مليو",
      });
      return;
    }

    // Payments hain to delete nahi
    if (loan._count.loanPayments > 0) {
      res.status(400).json({
        success: false,
        message: `هن قرض ۾ ${loan._count.loanPayments} ادائيگيون آهن — پهريان ادائيگيون ختم ڪريو`,
      });
      return;
    }

    await prisma.loan.delete({ where: { id: id as string } });

    res.status(200).json({
      success: true,
      message: "قرض ڊاهي ڇڏيو ويو",
    });
  },
);

export {
  createLoan,
  getAllLoans,
  getLoanById,
  makeLoanPayment,
  updateLoan,
  deleteLoan,
};
