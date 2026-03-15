import { Router } from "express";
import {
  createSupplier,
  deleteSupplier,
  getAllSuppliers,
  updateSupplier,
} from "../controller/supplier.Controller";

const router = Router();

router.route("/supplier").get(getAllSuppliers);
router.route("/supplier").post(createSupplier);
router.route("/supplier/:id").put(updateSupplier);
router.route("/supplier/:id").delete(deleteSupplier);

export default router;
