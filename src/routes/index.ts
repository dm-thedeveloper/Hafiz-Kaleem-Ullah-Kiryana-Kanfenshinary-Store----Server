import { Router } from "express";
import productRoutes from "./product.Routes";
import supplierRoutes from "./supplier.Routes";
import billRoutes from "./bill.Routes";
import customerRoutes from "./customer.Routes";
import loanRoutes from "./loan.Routes";

const router = Router();

router.use(productRoutes);
router.use(supplierRoutes);
router.use(billRoutes);
router.use(customerRoutes);
router.use(loanRoutes);
export default router;
