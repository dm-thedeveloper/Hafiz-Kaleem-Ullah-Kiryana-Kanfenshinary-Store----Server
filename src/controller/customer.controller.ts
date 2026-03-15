import asyncHandler from "../utils/asyncHanlder";
import type { Request, Response } from "express";
import prisma from "../config/prisma.db";

// ✅ CREATE
const createCustomer = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { name, phone, address } = req.body;

    if (!name) {
      res.status(400).json({
        success: false,
        message: "نالو لازمي آهي",
      });
      return;
    }

    const customer = await prisma.customer.create({
      data: {
        name,
        phone: phone || null,
        address: address || null,
      },
    });

    res.status(201).json({
      success: true,
      message: "گراهڪ ڪاميابيءَ سان ٺهي ويو",
      data: customer,
    });
  },
);

// ✅ GET ALL — with search + pagination
const getAllCustomers = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const {
      search,
      page = "1",
      limit = "10",
      sortBy = "createdAt",
      order = "desc",
    } = req.query as {
      search?: string;
      page?: string;
      limit?: string;
      sortBy?: string;
      order?: string;
    };

    const pageNumber = parseInt(page);
    const limitNumber = parseInt(limit);
    const skip = (pageNumber - 1) * limitNumber;

    const where: any = {};

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        { address: { contains: search, mode: "insensitive" } },
      ];
    }

    const total = await prisma.customer.count({ where });

    const customers = await prisma.customer.findMany({
      where,
      orderBy: { [sortBy]: order as "asc" | "desc" },
      skip,
      take: limitNumber,
      include: {
        bills: {
          select: {
            id: true,
            billNumber: true,
            totalAmount: true,
            profit: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: 5, // last 5 bills
        },
        _count: { select: { bills: true } }, // total bills count
      },
    });

    // ✅ Har customer ka total kharch calculate karo
    const customersWithStats = customers.map((c) => ({
      ...c,
      totalSpent: c.bills.reduce((sum, b) => sum + (b.totalAmount ?? 0), 0),
      totalBills: c._count.bills,
    }));

    res.status(200).json({
      success: true,
      message: "گراهڪ ملي ويا",
      data: customersWithStats,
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

// ✅ GET ONE — with full bill history
const getCustomer = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const customer = await prisma.customer.findUnique({
      where: { id: id as string },
      include: {
        bills: {
          orderBy: { createdAt: "desc" },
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
      },
    });

    if (!customer) {
      res.status(404).json({
        success: false,
        message: "گراهڪ نه مليو",
      });
      return;
    }

    // ✅ Customer stats
    const totalSpent =
      customer.bills?.reduce((s, b) => s + (b.totalAmount ?? 0), 0) || 0;
    const totalBills = customer.bills?.length || 0;
    const avgBillAmount = totalBills > 0 ? totalSpent / totalBills : 0;

    res.status(200).json({
      success: true,
      message: "گراهڪ مليو",
      data: {
        ...customer,
        stats: {
          totalBills,
          totalSpent,
          avgBillAmount: avgBillAmount.toFixed(2),
        },
      },
    });
  },
);

// ✅ UPDATE
const updateCustomer = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const { name, phone, address } = req.body;

    const existing = await prisma.customer.findUnique({
      where: { id: id as string },
    });
    if (!existing) {
      res.status(404).json({
        success: false,
        message: "گراهڪ نه مليو",
      });
      return;
    }

    // Phone duplicate check — apne id ko chhod ke
    if (phone && phone !== existing.phone) {
      const phoneExists = await prisma.customer.findFirst({
        where: { phone, NOT: { id: id as string } },
      });
      if (phoneExists) {
        res.status(400).json({
          success: false,
          message: "هي فون نمبر ٻئي گراهڪ وٽ آهي",
        });
        return;
      }
    }

    const updated = await prisma.customer.update({
      where: { id: id as string },
      data: {
        name: name ?? existing.name,
        phone: phone ?? existing.phone,
        address: address ?? existing.address,
      },
    });

    res.status(200).json({
      success: true,
      message: "گراهڪ تازو ٿي ويو",
      data: updated,
    });
  },
);

// ✅ DELETE
const deleteCustomer = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const existing = await prisma.customer.findUnique({
      where: { id: id as string },
      include: { _count: { select: { bills: true } } },
    });

    if (!existing) {
      res.status(404).json({
        success: false,
        message: "گراهڪ نه مليو",
      });
      return;
    }

    // ✅ Bills hain to delete nahi karo
    if (existing._count.bills > 0) {
      res.status(400).json({
        success: false,
        message: `هن گراهڪ جا ${existing._count.bills} بل آهن — پهريان بل ختم ڪريو`,
      });
      return;
    }

    await prisma.customer.delete({ where: { id: id as string } });

    res.status(200).json({
      success: true,
      message: "گراهڪ ڊاهي ڇڏيو ويو",
    });
  },
);

export {
  createCustomer,
  getAllCustomers,
  getCustomer,
  updateCustomer,
  deleteCustomer,
};
