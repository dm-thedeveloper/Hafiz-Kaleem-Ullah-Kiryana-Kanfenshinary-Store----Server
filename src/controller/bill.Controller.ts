import type { Request, Response } from "express";
import asyncHandler from "../utils/asyncHanlder";
import prisma from "../config/prisma.db";

// ✅ CREATE BILL
const createBill = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const {
      customerId,
      customerName,
      customerPhone,
      customerAddress,
      items,
      payment,
    }: {
      customerId?: string;
      customerName?: string;
      customerPhone?: string;
      customerAddress?: string;
      items: {
        productId: string;
        quantity: number;
        priceAtSale?: number;
        costAtSale?: number;
        profit?: number;
      }[];
      payment?: {
        method: "CASH" | "UDHAAAR" | "ONLINE";
        amount: number;
        status?: "PENDING" | "SUCCESS" | "FAILED" | "REFUNDED";
        notes?: string;
        receiptUrl?: string[];
      };
    } = req.body;

    if (!items || items.length === 0) {
      res.status(400).json({
        success: false,
        message: "بل ۾ گهٽ ۾ گهٽ هڪ شيءِ هجڻ ضروري آهي",
      });
      return;
    }

    // ✅ Customer resolve
    let finalCustomerId: string | null = null;

    if (customerId) {
      const existing = await prisma.customer.findUnique({
        where: { id: customerId },
      });
      if (!existing) {
        res.status(404).json({ success: false, message: "گراهڪ نه مليو" });
        return;
      }
      finalCustomerId = customerId;
    } else if (customerName) {
      const newCustomer = await prisma.customer.create({
        data: {
          name: customerName,
          phone: customerPhone || null,
          address: customerAddress || null,
        },
      });
      finalCustomerId = newCustomer.id;
    }

    // ✅ Products fetch
    const productIds = items.map((i) => i.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
    });

    // ✅ Validation
    for (const item of items) {
      const product = products.find((p) => p.id === item.productId);
      if (!product) {
        res.status(404).json({
          success: false,
          message: `پروڊڪٽ نه مليو: ${item.productId}`,
        });
        return;
      }
      if (!product.isActive) {
        res.status(400).json({
          success: false,
          message: `${product.name} فعال نه آهي`,
        });
        return;
      }
      if (product.stock && product.stock < item.quantity) {
        res.status(400).json({
          success: false,
          message: `${product.name} جو اسٽاڪ گهٽ آهي — دستياب: ${product.stock} ${product.saleUnit}`,
        });
        return;
      }
    }

    // ✅ BillItems calculate
    const billItemsData = items.map((item) => {
      const product = products.find((p) => p.id === item.productId)!;
      const priceAtSale = item.priceAtSale ?? product.retailPrice ?? 0;
      const costAtSale =
        item.costAtSale ??
        (product.wholesalePrice
          ? product.wholesalePrice / (product.conversionRate ?? 1)
          : 0);
      const profit = item.profit ?? (priceAtSale - costAtSale) * item.quantity;

      return {
        productId: item.productId,
        quantity: item.quantity,
        priceAtSale,
        costAtSale,
        profit,
      };
    });

    const totalAmount = billItemsData.reduce(
      (s, i) => s + i.priceAtSale * i.quantity,
      0,
    );
    const totalCost = billItemsData.reduce(
      (s, i) => s + i.costAtSale * i.quantity,
      0,
    );
    const totalProfit = totalAmount - totalCost;

    // ✅ Transaction
    const bill = await prisma.$transaction(
      async (tx) => {
        const newBill = await tx.bill.create({
          data: {
            customerId: finalCustomerId,
            totalAmount,
            totalCost,
            profit: totalProfit,
            items: { create: billItemsData },
            // Payment
            ...(payment && {
              payments: {
                create: {
                  method: payment.method,
                  amount: payment.amount,
                  status:
                    payment.status ??
                    (payment.method === "UDHAAAR" ? "PENDING" : "SUCCESS"),
                  notes: payment.notes || null,
                  receiptUrl: payment.receiptUrl ?? [],
                },
              },
            }),
          },
          include: {
            customer: true,
            items: {
              include: {
                product: { select: { name: true, saleUnit: true } },
              },
            },
            payments: true,
          },
        });

        // Stock decrement — Promise.all
        await Promise.all(
          items.map((item) =>
            tx.product.update({
              where: { id: item.productId },
              data: { stock: { decrement: item.quantity } },
            }),
          ),
        );

        // Udhaar → Loan banao
        if (payment?.method === "UDHAAAR" && finalCustomerId) {
          await tx.loan.create({
            data: {
              billId: newBill.id,
              customerId: finalCustomerId,
              totalAmount: payment.amount,
              paidAmount: 0,
              remainingAmount: payment.amount,
              status: "ACTIVE",
            },
          });
        }

        return newBill;
      },
      { timeout: 15000 },
    );

    res.status(201).json({
      success: true,
      message: "بل ڪاميابيءَ سان ٺهي ويو",
      data: {
        ...bill,
        summary: {
          totalItems: items.length,
          totalAmount,
          totalCost: totalCost.toFixed(2),
          profit: totalProfit.toFixed(2),
          profitMargin: `${((totalProfit / totalAmount) * 100).toFixed(1)}%`,
        },
      },
    });
  },
);

// ✅ GET ALL BILLS
const getAllBills = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const {
      search,
      customerId,
      paymentMethod,
      dateFrom,
      dateTo,
      page = "1",
      limit = "10",
      sortBy = "createdAt",
      order = "desc",
    } = req.query as {
      search?: string;
      customerId?: string;
      paymentMethod?: string;
      dateFrom?: string;
      dateTo?: string;
      page?: string;
      limit?: string;
      sortBy?: string;
      order?: string;
    };

    const pageNumber = parseInt(page);
    const limitNumber = parseInt(limit);
    const skip = (pageNumber - 1) * limitNumber;

    const where: any = {};

    if (customerId) where.customerId = customerId;

    if (paymentMethod) {
      where.payments = { some: { method: paymentMethod } };
    }

    if (dateFrom || dateTo) {
      where.createdAt = {
        ...(dateFrom && { gte: new Date(dateFrom) }),
        ...(dateTo && { lte: new Date(dateTo + "T23:59:59") }),
      };
    }

    if (search) {
      where.OR = [
        { customer: { name: { contains: search, mode: "insensitive" } } },
        { billNumber: { equals: parseInt(search) || undefined } },
      ];
    }

    const total = await prisma.bill.count({ where });

    const bills = await prisma.bill.findMany({
      where,
      orderBy: { [sortBy]: order as "asc" | "desc" },
      skip,
      take: limitNumber,
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        payments: { select: { method: true, amount: true, status: true } },
        _count: { select: { items: true } },
      },
    });

    // Summary stats
    const stats = await prisma.bill.aggregate({
      where,
      _sum: { totalAmount: true, profit: true },
      _count: { id: true },
    });

    res.status(200).json({
      success: true,
      message: "بل مليا",
      data: bills,
      stats: {
        totalBills: stats._count.id,
        totalRevenue: stats._sum.totalAmount || 0,
        totalProfit: stats._sum.profit || 0,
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

// ✅ GET ONE BILL
const getBillById = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const bill = await prisma.bill.findUnique({
      where: { id: id as string },
      include: {
        customer: true,
        items: {
          include: {
            product: {
              select: {
                name: true,
                saleUnit: true,
                purchaseUnit: true,
                images: true,
              },
            },
          },
        },
        payments: true,
        loans: true,
      },
    });

    if (!bill) {
      res.status(404).json({ success: false, message: "بل نه مليو" });
      return;
    }

    res.status(200).json({ success: true, message: "بل مليو", data: bill });
  },
);

// ✅ DELETE BILL — stock wapas karo
const deleteBill = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const bill = await prisma.bill.findUnique({
      where: { id: id as string },
      include: {
        items: true,
        loans: true,
      },
    });

    if (!bill) {
      res.status(404).json({ success: false, message: "بل نه مليو" });
      return;
    }

    // Active loan hai to delete nahi
    if (bill.loans && bill.loans.status !== "CLOSED") {
      res.status(400).json({
        success: false,
        message: "هن بل تي قرض آهي — پهريان قرض بند ڪريو",
      });
      return;
    }

    await prisma.$transaction(
      async (tx) => {
        // BillItems delete
        await tx.billItem.deleteMany({ where: { billId: id as string } });

        // Payments delete
        await tx.payment.deleteMany({ where: { billId: id as string } });

        // Loan delete (if closed)
        if (bill.loans) {
          await tx.loanPayment.deleteMany({
            where: { loanId: bill.loans!.id },
          });
          await tx.loan.delete({ where: { id: bill.loans!.id } });
        }

        // Stock wapas karo
        await Promise.all(
          bill.items.map((item) =>
            tx.product.update({
              where: { id: item.productId },
              data: { stock: { increment: item.quantity ?? 0 } },
            }),
          ),
        );

        // Bill delete
        await tx.bill.delete({ where: { id: id as string } });
      },
      { timeout: 15000 },
    );

    res.status(200).json({
      success: true,
      message: "بل ڊاهي ڇڏيو ويو ۽ اسٽاڪ واپس ٿي ويو",
    });
  },
);

export { createBill, getAllBills, getBillById, deleteBill };
