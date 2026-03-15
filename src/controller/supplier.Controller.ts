import type { Request, Response } from "express";
import prisma from "../config/prisma.db";
import asyncHandler from "../utils/asyncHanlder";

// ✅ CREATE
const createSupplier = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const {
      supplierName,
      shopName,
      phone,
      whatsAppNumber,
      address,
      manager,
      email,
      image,
    } = req.body;

    if (!supplierName || !shopName) {
      res.status(400).json({
        success: false,
        message: "supplierName ۽ shopName ضروري آهن",
      });
      return;
    }

    const supplier = await prisma.supplier.create({
      data: {
        supplierName,
        shopName,
        phone: phone || null,
        whatsAppNumber: whatsAppNumber || null,
        address: address || null,
        manager: manager || null,
        email: email || null,
        image: image || null,
      },
    });

    res.status(201).json({
      success: true,
      message: "سپلائر ڪاميابيءَ سان ٺهي ويو",
      data: supplier,
    });
  },
);

// ✅ GET ALL
const getAllSuppliers = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const {
      search,
      hasProducts, // ?hasProducts=true — sirf jinke products hain
      isComplete, // ?isComplete=true
      page = "1",
      limit = "10",
      sortBy = "createdAt",
      order = "desc",
    } = req.query as {
      search?: string;
      hasProducts?: string;
      isComplete?: string;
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
        { supplierName: { contains: search, mode: "insensitive" } },
        { shopName: { contains: search, mode: "insensitive" } },
        { manager: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ];
    }

    if (isComplete !== undefined) {
      where.isComplete = isComplete === "true";
    }

    if (hasProducts === "true") {
      where.products = { some: {} };
    }

    const total = await prisma.supplier.count({ where });

    const suppliers = await prisma.supplier.findMany({
      where,
      orderBy: { [sortBy]: order as "asc" | "desc" },
      skip,
      take: limitNumber,
      include: {
        products: {
          select: {
            id: true,
            name: true,
            stock: true,
            retailPrice: true,
            saleUnit: true,
            isActive: true,
          },
        },
        _count: { select: { products: true } },
      },
    });

    res.status(200).json({
      success: true,
      message: "سپلائر حاصل ٿيا",
      data: suppliers,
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

// ✅ GET ONE
const getSupplierById = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const supplier = await prisma.supplier.findUnique({
      where: { id: id as string },
      include: {
        products: {
          select: {
            id: true,
            name: true,
            stock: true,
            retailPrice: true,
            wholesalePrice: true,
            saleUnit: true,
            isActive: true,
            images: true,
            lowStockAlert: true,
          },
        },
        _count: { select: { products: true } },
      },
    });

    if (!supplier) {
      res.status(404).json({
        success: false,
        message: "سپلائر نه مليو",
      });
      return;
    }

    // Stats
    const totalStock = supplier.products.reduce(
      (s, p) => s + (p.stock || 0),
      0,
    );
    const totalValue = supplier.products.reduce(
      (s, p) => s + (p.stock || 0) * (p.retailPrice || 0),
      0,
    );
    const activeProducts = supplier.products.filter((p) => p.isActive).length;

    res.status(200).json({
      success: true,
      message: "سپلائر مليو",
      data: {
        ...supplier,
        stats: {
          totalProducts: supplier._count.products,
          activeProducts,
          totalStock,
          totalInventoryValue: totalValue.toFixed(2),
        },
      },
    });
  },
);

// ✅ UPDATE
const updateSupplier = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const {
      supplierName,
      shopName,
      phone,
      whatsAppNumber,
      address,
      manager,
      email,
      image,
      isComplete,
    } = req.body;

    const existing = await prisma.supplier.findUnique({
      where: { id: id as string },
    });
    if (!existing) {
      res.status(404).json({
        success: false,
        message: "سپلائر نه مليو",
      });
      return;
    }

    // Phone duplicate — apne id ko chhod ke
    if (phone && phone !== existing.phone) {
      const phoneExists = await prisma.supplier.findFirst({
        where: { phone, NOT: { id: id as string } },
      });
      if (phoneExists) {
        res.status(400).json({
          success: false,
          message: "هي فون نمبر ٻئي سپلائر وٽ آهي",
        });
        return;
      }
    }

    // Email duplicate
    if (email && email !== existing.email) {
      const emailExists = await prisma.supplier.findFirst({
        where: { email, NOT: { id: id as string } },
      });
      if (emailExists) {
        res.status(400).json({
          success: false,
          message: "هي اي ميل ٻئي سپلائر وٽ آهي",
        });
        return;
      }
    }

    const updated = await prisma.supplier.update({
      where: { id: id as string },
      data: {
        supplierName: supplierName ?? existing.supplierName,
        shopName: shopName ?? existing.shopName,
        phone: phone ?? existing.phone,
        whatsAppNumber: whatsAppNumber ?? existing.whatsAppNumber,
        address: address ?? existing.address,
        manager: manager ?? existing.manager,
        email: email ?? existing.email,
        image: image ?? existing.image,
        isComplete: isComplete ?? existing.isComplete,
      },
      include: {
        _count: { select: { products: true } },
      },
    });

    res.status(200).json({
      success: true,
      message: "سپلائر تازو ٿي ويو",
      data: updated,
    });
  },
);

// ✅ DELETE
const deleteSupplier = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const existing = await prisma.supplier.findUnique({
      where: { id: id as string },
      include: { _count: { select: { products: true } } },
    });

    if (!existing) {
      res.status(404).json({
        success: false,
        message: "سپلائر نه مليو",
      });
      return;
    }

    // Products hain to delete nahi
    if (existing._count.products > 0) {
      res.status(400).json({
        success: false,
        message: `هن سپلائر جا ${existing._count.products} پروڊڪٽ آهن — پهريان پروڊڪٽ هٽايو`,
      });
      return;
    }

    await prisma.supplier.delete({ where: { id: id as string } });

    res.status(200).json({
      success: true,
      message: "سپلائر ڊاهي ڇڏيو ويو",
    });
  },
);

export {
  createSupplier,
  getAllSuppliers,
  getSupplierById,
  updateSupplier,
  deleteSupplier,
};
