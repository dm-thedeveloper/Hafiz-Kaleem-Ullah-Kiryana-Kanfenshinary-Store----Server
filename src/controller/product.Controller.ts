import type { Request, Response } from "express";
import asyncHandler from "../utils/asyncHanlder";
import prisma from "../config/prisma.db";

// ✅ CREATE
const createProduct = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const {
      name,
      description,
      purchaseUnit,
      saleUnit,
      conversionRate,
      wholesalePrice,
      retailPrice,
      stock,
      images,
      lowStockAlert,
      expiryDate,
      expiryAlert,
      isActive,
      supplierId,
      supplierName,
      shopName,
      phone,
      whatsAppNumber,
      address,
      manager,
      email,
    } = req.body;

    if (
      !name ||
      !purchaseUnit ||
      !saleUnit ||
      !conversionRate ||
      !wholesalePrice ||
      !retailPrice ||
      !stock
    ) {
      res.status(400).json({
        success: false,
        message:
          "name, purchaseUnit, saleUnit, conversionRate, wholesalePrice, retailPrice, stock ضروري آهن",
      });
      return;
    }

    if (conversionRate <= 0) {
      res.status(400).json({
        success: false,
        message: "conversionRate صفر کان وڌيڪ هجڻ گهرجي",
      });
      return;
    }

    if (wholesalePrice <= 0 || retailPrice <= 0) {
      res
        .status(400)
        .json({ success: false, message: "قيمتون صفر کان وڌيڪ هجڻ گهرجن" });
      return;
    }

    // ✅ Supplier resolve
    let finalSupplierId: string;

    if (supplierId) {
      const existing = await prisma.supplier.findUnique({
        where: { id: supplierId },
      });
      if (!existing) {
        res.status(404).json({ success: false, message: "سپلائر نه مليو" });
        return;
      }
      finalSupplierId = supplierId;
    } else {
      if (!supplierName || !shopName) {
        res.status(400).json({
          success: false,
          message: "نئي سپلائر لاءِ supplierName ۽ shopName ضروري آهن",
        });
        return;
      }
      const newSupplier = await prisma.supplier.create({
        data: {
          supplierName,
          shopName,
          phone: phone || null,
          whatsAppNumber: whatsAppNumber || null,
          address: address || null,
          manager: manager || null,
          email: email || null,
        },
      });
      finalSupplierId = newSupplier.id;
    }

    const costPerSaleUnit = wholesalePrice / conversionRate;

    const product = await prisma.product.create({
      data: {
        name,
        description: description || null,
        purchaseUnit,
        saleUnit,
        conversionRate,
        wholesalePrice,
        retailPrice,
        stock,
        images: Array.isArray(images) ? images : images ? [images] : [],
        lowStockAlert: lowStockAlert ?? 10,
        expiryDate: expiryDate ? new Date(expiryDate) : null,
        expiryAlert: expiryAlert ?? 7,
        isActive: isActive ?? true,
        supplierId: finalSupplierId,
      },
      include: { supplier: true },
    });

    res.status(201).json({
      success: true,
      message: "پروڊڪٽ ڪاميابيءَ سان ٺهي ويو",
      data: {
        ...product,
        costPerSaleUnit,
        profitPerSaleUnit: retailPrice - costPerSaleUnit,
        stockInPurchaseUnit: stock / conversionRate,
      },
    });
  },
);

// ✅ GET ALL
const getAllProducts = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const {
      search,
      supplierId,
      isActive,
      lowStock,
      expiringSoon,
      unit,
      page = "1",
      limit = "10",
      sortBy = "createdAt",
      order = "desc",
    } = req.query as {
      search?: string;
      supplierId?: string;
      isActive?: string;
      lowStock?: string;
      expiringSoon?: string;
      unit?: string;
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
        { description: { contains: search, mode: "insensitive" } },
      ];
    }
    if (supplierId) where.supplierId = supplierId;
    if (isActive !== undefined) where.isActive = isActive === "true";
    if (unit) where.saleUnit = unit;
    if (lowStock === "true") {
      where.AND = [
        { stock: { not: null } },
        { lowStockAlert: { not: null } },
        { stock: { lte: prisma.product.fields.lowStockAlert } },
      ];
    }
    if (expiringSoon === "true") {
      const today = new Date();
      const alertDate = new Date();
      alertDate.setDate(today.getDate() + 7);
      where.expiryDate = { lte: alertDate, gte: today };
    }

    const total = await prisma.product.count({ where });
    const products = await prisma.product.findMany({
      where,
      orderBy: { [sortBy]: order as "asc" | "desc" },
      skip,
      take: limitNumber,
      include: { supplier: true },
    });

    res.status(200).json({
      success: true,
      message: "پروڊڪٽ حاصل ٿيا",
      data: products,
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
const getProductById = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const product = await prisma.product.findUnique({
      where: { id: id as string },
      include: {
        supplier: true,
        billItems: {
          orderBy: { bill: { createdAt: "desc" } },
          take: 10,
          include: {
            bill: {
              select: {
                billNumber: true,
                createdAt: true,
                customer: { select: { name: true } },
              },
            },
          },
        },
        _count: { select: { billItems: true } },
      },
    });

    if (!product) {
      res.status(404).json({ success: false, message: "پروڊڪٽ نه مليو" });
      return;
    }

    const costPerSaleUnit =
      (product.wholesalePrice || 0) / (product.conversionRate || 1);
    const profitPerSaleUnit = (product.retailPrice || 0) - costPerSaleUnit;
    const totalSold = product.billItems.reduce(
      (s, i) => s + (i.quantity || 0),
      0,
    );
    const totalRevenue = product.billItems.reduce(
      (s, i) => s + (i.quantity || 0) * (i.priceAtSale || 0),
      0,
    );
    const totalProfit = product.billItems.reduce(
      (s, i) => s + (i.profit || 0),
      0,
    );

    res.status(200).json({
      success: true,
      message: "پروڊڪٽ مليو",
      data: {
        ...product,
        stats: {
          costPerSaleUnit: costPerSaleUnit.toFixed(2),
          profitPerSaleUnit: profitPerSaleUnit.toFixed(2),
          profitMargin: product.retailPrice
            ? `${((profitPerSaleUnit / product.retailPrice) * 100).toFixed(1)}%`
            : "0%",
          stockInPurchaseUnit: product.stock
            ? (product.stock / (product.conversionRate || 1)).toFixed(2)
            : 0,
          totalSold,
          totalRevenue: totalRevenue.toFixed(2),
          totalProfit: totalProfit.toFixed(2),
          totalBills: product._count.billItems,
        },
      },
    });
  },
);

// ✅ UPDATE
const updateProduct = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const {
      name,
      description,
      purchaseUnit,
      saleUnit,
      conversionRate,
      wholesalePrice,
      retailPrice,
      stock,
      images,
      lowStockAlert,
      expiryDate,
      expiryAlert,
      isActive,
      supplierId,
      isComplete,
    } = req.body;

    const existing = await prisma.product.findUnique({
      where: { id: id as string },
    });
    if (!existing) {
      res.status(404).json({ success: false, message: "پروڊڪٽ نه مليو" });
      return;
    }

    // Supplier change karna hai?
    if (supplierId && supplierId !== existing.supplierId) {
      const supplierExists = await prisma.supplier.findUnique({
        where: { id: supplierId },
      });
      if (!supplierExists) {
        res
          .status(404)
          .json({ success: false, message: "نئون سپلائر نه مليو" });
        return;
      }
    }

    const updated = await prisma.product.update({
      where: { id: id as string },
      data: {
        name: name ?? existing.name,
        description: description ?? existing.description,
        purchaseUnit: purchaseUnit ?? existing.purchaseUnit,
        saleUnit: saleUnit ?? existing.saleUnit,
        conversionRate: conversionRate ?? existing.conversionRate,
        wholesalePrice: wholesalePrice ?? existing.wholesalePrice,
        retailPrice: retailPrice ?? existing.retailPrice,
        stock: stock ?? existing.stock,
        images: Array.isArray(images) ? images : existing.images,
        lowStockAlert: lowStockAlert ?? existing.lowStockAlert,
        expiryDate: expiryDate ? new Date(expiryDate) : existing.expiryDate,
        expiryAlert: expiryAlert ?? existing.expiryAlert,
        isActive: isActive ?? existing.isActive,
        isComplete: isComplete ?? existing.isComplete,
        supplierId: supplierId ?? existing.supplierId,
      },
      include: { supplier: true },
    });

    const costPerSaleUnit =
      (updated.wholesalePrice || 0) / (updated.conversionRate || 1);

    res.status(200).json({
      success: true,
      message: "پروڊڪٽ تازو ٿي ويو",
      data: {
        ...updated,
        costPerSaleUnit: costPerSaleUnit.toFixed(2),
        profitPerSaleUnit: (
          (updated.retailPrice || 0) - costPerSaleUnit
        ).toFixed(2),
      },
    });
  },
);

// ✅ DELETE
const deleteProduct = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const existing = await prisma.product.findUnique({
      where: { id: id as string },
      include: { _count: { select: { billItems: true } } },
    });

    if (!existing) {
      res.status(404).json({ success: false, message: "پروڊڪٽ نه مليو" });
      return;
    }

    // BillItems hain to delete nahi
    if (existing._count.billItems > 0) {
      res.status(400).json({
        success: false,
        message: `هن پروڊڪٽ جا ${existing._count.billItems} بل آهن — ان کي غير فعال ڪريو`,
      });
      return;
    }

    await prisma.product.delete({ where: { id: id as string } });

    res.status(200).json({
      success: true,
      message: "پروڊڪٽ ڊاهي ڇڏيو ويو",
    });
  },
);

// ✅ TOGGLE ACTIVE
const toggleProductStatus = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;

    const existing = await prisma.product.findUnique({
      where: { id: id as string },
    });
    if (!existing) {
      res.status(404).json({ success: false, message: "پروڊڪٽ نه مليو" });
      return;
    }

    const updated = await prisma.product.update({
      where: { id: id as string },
      data: { isActive: !existing.isActive },
    });

    res.status(200).json({
      success: true,
      message: updated.isActive ? "پروڊڪٽ فعال ٿي ويو" : "پروڊڪٽ بند ٿي ويو",
      data: { id: updated.id, isActive: updated.isActive },
    });
  },
);

export {
  createProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  toggleProductStatus,
};
