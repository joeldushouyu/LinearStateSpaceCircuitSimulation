import numpy as np
import sys

from aie.dialects.aie import *
from aie.dialects.aiex import *
from aie.extras.context import mlir_mod_ctx
from aie.iron.controlflow import range_
import math

import numpy as np
import sys

from ml_dtypes import bfloat16
from aie.extras.context import mlir_mod_ctx
from aie.dialects.aie import *
from aie.dialects.aiex import *
from aie.iron.controlflow import range_

import numpy as np
import sys

from aie.dialects.aie import *
from aie.dialects.aiex import *
from aie.extras.context import mlir_mod_ctx
from aie.iron.controlflow import range_

from aie.dialects import memref

from aie.dialects._aie_ops_gen import buffer as buffer_raw
from aie.helpers.util import try_convert_np_type_to_mlir_type
import numpy as np
import sys
from aie.utils.trace import configure_trace, start_trace
from aie.utils.trace.events import PortEvent, CoreEvent, MemEvent
from enum import IntEnum
from aie.extras.dialects.arith import constant, index_cast

from aie.ir import *
from aie.ir import MemRefType, IndexType
from aie.dialects import arith, memref
from aie.dialects.memref import AllocaScopeOp

from aie.helpers.util import np_ndarray_type_to_memref_type
from aie.dialects.memref import alloc, store, alloca
from aie.extras import types as T


from aie.dialects.aiex import control_packet
import os
import json
import json




from aie._mlir_libs._mlir.ir import Attribute
from aie.dialects._aiex_ops_gen import _Dialect
from aie._mlir_libs._mlir.ir import Block




def custom_ceil(x, multiplier):
  return math.ceil(x / multiplier) * multiplier




def generate_packet_attribute(packet_type:int, packet_id:int):
    return Attribute.parse(f"#aie.packet_info<pkt_type = {packet_type}, pkt_id = {packet_id}>")

kernel_mat_v_size = 16
def single_mat_vect_mult():
    dev = AIEDevice.npu2
    


    script_dir = os.path.dirname(os.path.abspath(__file__))  # Directory of the script
    file_path = os.path.join(script_dir, "final_config.json")

    with open(file_path, "r") as f:
        extracted_data = json.load(f)

    trace_size = extracted_data.get("trace_size")
    state_size = extracted_data.get("state_size")
    u_size = extracted_data.get("u_size")
    y_size = extracted_data.get("y_size")
    diode_size = extracted_data.get("diode_size")
    switch_size = extracted_data.get("switch_size")
    C1_DSW_row_size = extracted_data.get("C1_DSW_row_size")
    C1_DSW_col_size = extracted_data.get("C1_DSW_col_size")
    C1_DSW_matrix_size = extracted_data.get("C1_DSW_matrix_size")
    C1_DSW_buffer_size = extracted_data.get("C1_DSW_buffer_size")
    A_B_C_D_row_size = extracted_data.get("A_B_C_D_row_size")
    A_B_C_D_col_size = extracted_data.get("A_B_C_D_col_size")
    A_B_C_D_matrix_size = extracted_data.get("A_B_C_D_matrix_size")
    A_B_C_D_buffer_size = extracted_data.get("A_B_C_D_buffer_size")
    AB_matrix_size = extracted_data.get("AB_mat_size")
    CD_nat_or_imp_matrix_size= extracted_data.get("CD_nat_or_imp_mat_size")
    input_switch_size = extracted_data.get("input_switch_size")
    input_size_per_iteration = extracted_data.get("input_size_per_iteration")
    output_size_per_iteration = extracted_data.get("output_size_per_iteration")
    iteration_step_per_ping_pong_buffer = extracted_data.get("iteration_step_per_ping_pong_buffer")
    buffer_size_of_in_ping_pong = extracted_data.get("buffer_size_of_in_ping_poing")
    buffer_size_of_out_ping_pong = extracted_data.get("buffer_size_of_out_ping_pong")
    ping_pong_buffer_iteration = extracted_data.get("ping_pong_buffer_iteration")
    buffer_size_of_cur_X_U = extracted_data.get("buffer_size_of_cur_X_U")
    buffer_size_of_C1_DSW_mat_res = extracted_data.get("buffer_size_of_C1_DSW_mat_res")
    buffer_size_of_A_B_C_D_mat_res = extracted_data.get("buffer_size_of_A_B_C_D_mat_res")
    stack_size_in_byte = extracted_data.get("stack_size")
    total_switch_diode_state = extracted_data.get("total_switch_diode_state")
    dtype_in = np.dtype[np.float32]
    dtype_out = np.dtype[np.float32]
    dtype_npuint32  = np.dtype[np.uint32]
    
    SHIMTILE_0_CONTROL_ID=8
    @device(AIEDevice.npu2)
    def device_body():


   
        # Tile declarations
        ShimTile_0 = tile(0, 0, packet_type=0, packet_id=SHIMTILE_0_CONTROL_ID)
        ShimTile_1 = tile(1, 0)        
        ComputeTile_0_2 = tile(0, 2) # round robin allocation bank allocation        
        ComputeTile_0_3 = tile(0,3)

        control_packet_ty = np.ndarray[ (16,),dtype_npuint32  ]
        control_packet_CT_out = [
            buffer(tile=ComputeTile_0_3, datatype=control_packet_ty, name="control_packet_CT_out" )
        ]

        control_packet_CT_out_prod_lock = lock(ComputeTile_0_3, lock_id=4, init=1, sym_name="control_packet_CT_out_prod_lock")
        control_packet_CT_out_con_lock = lock(ComputeTile_0_3, lock_id=5, init=0, sym_name="control_packet_CT_out_con_lock")

        control_packet_CT_in = [
            buffer(tile=ComputeTile_0_3,datatype=control_packet_ty, name="control_packet_CT_in"   )
        ]
        control_packet_CT_in_prod_lock = lock(ComputeTile_0_3, lock_id=6, init=1, sym_name="control_packet_CT_in_prod_lock")
        control_packet_CT_in_con_lock = lock(ComputeTile_0_3, lock_id=7, init=0, sym_name="control_packet_CT_in_con_lock")
        
        C1_DSW_matrix_ty = np.ndarray[ (C1_DSW_matrix_size,), dtype_in]
        AB_matrix_ty = np.ndarray[(AB_matrix_size,), dtype_in]
        CD_natural_impulse_matrix_ty = np.ndarray[(CD_nat_or_imp_matrix_size*2, ), dtype_in]
        
        C1_DSW_matrix_buffer= [
            buffer(tile=ComputeTile_0_3, datatype= C1_DSW_matrix_ty, name="C1_DSW_matrix_buffer")
        ]
        C1_DSW_matrix_prod_lock = lock(ComputeTile_0_3, lock_id=8, init=1, sym_name="C1_DSW_matrix_prod_lock")
        C1_DSW_matrix_con_lock = lock(ComputeTile_0_3, lock_id=9, init=0, sym_name="C1_DSW_matrix_con_lock")

        
        AB_matrix_buffer = [
            buffer(tile=ComputeTile_0_3, datatype=AB_matrix_ty, name="AB_matrix_buffer")
            
        ]
        AB_matrix_prod_lock = lock(ComputeTile_0_3, lock_id=10, init=1, sym_name="AB_matrix_prod_lock")
        AB_matrix_con_lock = lock(ComputeTile_0_3, lock_id=11, init=0, sym_name="AB_matrix_con_lock")

        
        CD_natural_impulse_matrix_buffer = [
            buffer(tile=ComputeTile_0_3, datatype=CD_natural_impulse_matrix_ty, name="CD_natural_impulse_matrix_buffer")
        ]
        CD_natural_matrix_prod_lock = lock(ComputeTile_0_3, lock_id=12, init=1, sym_name="CD_natural_impulse_matrix_prod_lock")
        CD_natural_matrix_con_lock = lock(ComputeTile_0_3, lock_id=13, init=0, sym_name="CD_natural_impulse_matrix_con_lock")
        CD_impulse_matrix_prod_lock = lock(ComputeTile_0_3, lock_id=14, init=1, sym_name="CD_impulse_matrix_prod_lock")
        CD_impulse_matrix_con_lock = lock(ComputeTile_0_3, lock_id=15, init=0, sym_name="CD_impulse_matrix_con_lock")

        
        
    
        in_data_ty = np.ndarray[ (buffer_size_of_in_ping_pong, ), dtype_in]
        out_data_ty = np.ndarray[ (buffer_size_of_out_ping_pong, ), dtype_out]
        
        in_buffer = [
            buffer(tile=ComputeTile_0_2, datatype=in_data_ty, name=f"in_buffer_{0}"),
            buffer(tile=ComputeTile_0_2, datatype=in_data_ty, name=f"in_buffer_{1}"),
        ]
        in_buffer_prod_lock = lock(ComputeTile_0_2, lock_id=8, init=2, sym_name="in_buffer_p_lock")
        in_buffer_con_lock = lock(ComputeTile_0_2, lock_id=9, init=0, sym_name="in_buffer_c_lock")
  
  
        out_buffer = [
            buffer(tile=ComputeTile_0_2,datatype=out_data_ty, name=f"out_buffer_{0}" ), 
            buffer(tile=ComputeTile_0_2, datatype=out_data_ty, name=f"out_buffer_{1}" ), #             
        ]        
        out_buffer_prod_lock = lock(ComputeTile_0_2, lock_id=10, init=2)
        out_buffer_con_lock = lock(ComputeTile_0_2, lock_id=11, init=0)

        # first uint32 externalSwitchDiodeState
        # then external_switch_toggled(uint32 0==false, else is true)
        # then diode_change  (uint32 0== false, else is true)
        C_D_matrix_select_ty = np.ndarray[ (3, ), np.dtype[np.uint32]]
        C_D_matrix_select_buffer = [
            buffer(tile=ComputeTile_0_2, datatype=C_D_matrix_select_ty, name="C_D_matrix_select_buffer")   
        ]
        
        
        # strategy to balance out the S2MM workload on two port of CT_0_2

         
        @mem(ComputeTile_0_2)
        def m(block):
            s0 = dma_start(DMAChannelDir.S2MM, 0, dest=block[1], chain=block[3])
            with block[1]:
                use_lock(in_buffer_prod_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(in_buffer[0], offset=0, transfer_len=buffer_size_of_in_ping_pong)
                use_lock(in_buffer_con_lock, LockAction.Release, value=1)
                next_bd(block[2])
            with block[2]:
                use_lock(in_buffer_prod_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(in_buffer[1], offset=0, transfer_len=buffer_size_of_in_ping_pong)
                use_lock(in_buffer_con_lock, LockAction.Release, value=1)
                next_bd(block[1])
            with block[3]:
                s1= dma_start(DMAChannelDir.MM2S, 0, dest=block[4], chain=block[6])
            with block[4]:
                use_lock(out_buffer_con_lock, action=LockAction.AcquireGreaterEqual, value=1)
                dma_bd(out_buffer[0],  offset=0, transfer_len=buffer_size_of_out_ping_pong, packet=(0,9))
                use_lock(out_buffer_prod_lock, LockAction.Release, value=1)
                next_bd(block[5])
            with block[5]:
                use_lock(out_buffer_con_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(out_buffer[1],   offset=0, transfer_len=buffer_size_of_out_ping_pong, packet=(0,9))                
                use_lock(out_buffer_prod_lock, LockAction.Release, value=1)
                next_bd(block[4])
            with block[6]:
                EndOp()
        @mem(ComputeTile_0_3)
        def m(block):
            # s0  = dma_start(DMAChannelDir.S2MM, 0, dest=block[1], chain=block[3])
            # with block[1]:
            #     use_lock(switch_diode_prod_lock, LockAction.AcquireGreaterEqual, value=1)
            #     dma_bd(switch_diode_buffer[0], offset=0, transfer_len=C1_DSW_buffer_size)
            #     use_lock(switch_diode_con_lock, LockAction.Release, value=1)
            #     next_bd(block[2])
            # with block[2]:
            #     use_lock(A_B_C_D_prod_lock, LockAction.AcquireGreaterEqual, value=1)
            #     dma_bd( A_B_C_D_buffer[0], offset=0, transfer_len=A_B_C_D_buffer_size)
            #     use_lock(A_B_C_D_con_lock, LockAction.Release, value=1)
            #     next_bd(block[7]) # finished 
            # with block[3]:
            #     s1 = dma_start(DMAChannelDir.MM2S, 0, dest=block[4], chain=block[5])
            # with block[4]:
            #     use_lock(control_packet_CT_out_con_lock, LockAction.AcquireGreaterEqual, value=1)
            #     dma_bd(control_packet_CT_out[0],offset=0, transfer_len=2, packet=(0, 8), bd_id=4 )# have CT to set the len of control packet message
            #     use_lock(control_packet_CT_out_prod_lock, LockAction.Release, value=1)
            #     next_bd(block[4])                
            # with block[5]:
            #     s2 = dma_start(DMAChannelDir.S2MM, 1, dest=block[6], chain=block[7] )
            # with block[6]:
            #     use_lock(control_packet_CT_in_prod_lock, LockAction.AcquireGreaterEqual, value=1)
            #     dma_bd(control_packet_CT_in[0], offset=0, transfer_len=1) # can also be change by CT
            #     use_lock(control_packet_CT_in_con_lock, LockAction.Release, value=1)
            #     next_bd(block[6])
            # with block[7]:
            #     EndOp()
            
            
            s0 =  dma_start(DMAChannelDir.MM2S, 0, dest=block[1], chain=block[2])
            with block[1]:
                use_lock(control_packet_CT_out_con_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(control_packet_CT_out[0],offset=0, transfer_len=2, packet=(0, 8), bd_id=4 )# have CT to set the len of control packet message
                use_lock(control_packet_CT_out_prod_lock, LockAction.Release, value=1)
                next_bd(block[1])                
            with block[2]:
                s1= dma_start(DMAChannelDir.S2MM, 1, dest=block[3], chain=block[4] )
            with block[3]:
                use_lock(control_packet_CT_in_prod_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(control_packet_CT_in[0], offset=0, transfer_len=1) # can also be change by CT
                use_lock(control_packet_CT_in_con_lock, LockAction.Release, value=1)
                next_bd(block[3])
            with block[4]:
                s2  = dma_start(DMAChannelDir.S2MM, 0, dest=block[5], chain=block[12]) 
            with block[5]:
                use_lock(C1_DSW_matrix_prod_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(C1_DSW_matrix_buffer[0], offset=0, transfer_len=kernel_mat_v_size) # first transfer 16
                use_lock(C1_DSW_matrix_con_lock, LockAction.Release, value=1)
                next_bd(block[6])
            with block[6]:
                use_lock(C1_DSW_matrix_prod_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(C1_DSW_matrix_buffer[0], offset=kernel_mat_v_size, transfer_len=C1_DSW_matrix_size-kernel_mat_v_size )
                use_lock(C1_DSW_matrix_con_lock, LockAction.Release, value=1)
                next_bd(block[7])
            with block[7]:
                use_lock(AB_matrix_prod_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(AB_matrix_buffer[0], offset=0, transfer_len=kernel_mat_v_size)
                use_lock(AB_matrix_con_lock, LockAction.Release, value=1)
                next_bd(block[8])
            with block[8]:
                use_lock(CD_natural_matrix_prod_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(CD_natural_impulse_matrix_buffer[0], offset=0, transfer_len=kernel_mat_v_size)
                use_lock(CD_natural_matrix_con_lock, LockAction.Release, value=1)
                next_bd(block[9])
            with block[9]:
                use_lock(AB_matrix_prod_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(AB_matrix_buffer[0], offset=kernel_mat_v_size, transfer_len=AB_matrix_size - kernel_mat_v_size)
                use_lock(AB_matrix_con_lock, LockAction.Release, value=1)
                next_bd(block[10])                
            with block[10]:
                use_lock(CD_natural_matrix_prod_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(CD_natural_impulse_matrix_buffer[0], offset=kernel_mat_v_size, transfer_len= (CD_nat_or_imp_matrix_size)-kernel_mat_v_size)
                use_lock(CD_natural_matrix_con_lock, LockAction.Release, value=1)
                next_bd(block[11])
            with block[11]:
                use_lock(CD_impulse_matrix_prod_lock, LockAction.AcquireGreaterEqual, value=1)
                dma_bd(CD_natural_impulse_matrix_buffer[0], offset=CD_nat_or_imp_matrix_size, transfer_len=CD_nat_or_imp_matrix_size)
                use_lock(CD_impulse_matrix_con_lock, LockAction.Release, value=1)
                next_bd(block[5])
            with block[12]:
                EndOp()
                
        CT_0_3_main_func = external_func("CT_main", link_with="kernel1.o", inputs=[
            in_data_ty, out_data_ty,
            in_data_ty, out_data_ty,            
            np.int32, np.int32,
            C_D_matrix_select_ty,
            np.int32, np.int32,
            np.int32, np.int32,
            control_packet_ty,
            control_packet_ty,
            np.int32, np.int32,
            np.int32, np.int32,
            np.int32, np.int32,
            np.int32, np.int32,            
            C1_DSW_matrix_ty,
            AB_matrix_ty,
            CD_natural_impulse_matrix_ty                                           
        ])

        @core(ComputeTile_0_3, stack_size=stack_size_in_byte)
        def core_body():
            # for _ in range_(sys.maxsize):
            CT_0_3_main_func(
                in_buffer[0], out_buffer[0],
                in_buffer[1], out_buffer[1],                
                constant(8),constant(9),
                C_D_matrix_select_buffer[0],
                constant(48+4), constant(48+5),
                constant(48+6), constant(48+7),
                control_packet_CT_out[0],
                control_packet_CT_in[0],
                constant(48+8), constant(48+9),
                constant(48+10), constant(48+11),
                constant(48+12), constant(48+13),
                constant(48+14), constant(48+15),                
                C1_DSW_matrix_buffer[0],
                AB_matrix_buffer[0],
                CD_natural_impulse_matrix_buffer[0]
            )


        CT_0_2_main_func = external_func("CT_0_2_main", link_with="kernel2.o", inputs=[
            out_data_ty, out_data_ty,
            C_D_matrix_select_ty,
            np.int32, np.int32,
            np.int32, np.int32,
            np.int32, np.int32,
            CD_natural_impulse_matrix_ty                             
        ] )
        @core(ComputeTile_0_2, stack_size=stack_size_in_byte)
        def core_body():
            CT_0_2_main_func(
                out_buffer[0],out_buffer[1],
                C_D_matrix_select_buffer[0],
                constant(10+48),constant(11+48),
                constant(32+12), constant(32+13),
                constant(32+14), constant(32+15),  
                CD_natural_impulse_matrix_buffer[0]                
            )
            
        matrix_size =C1_DSW_buffer_size+A_B_C_D_buffer_size
        data_flow_out_size = buffer_size_of_out_ping_pong *ping_pong_buffer_iteration   # lest do 4 multple o f ping-pong size
        data_flow_in_size =  buffer_size_of_in_ping_pong*ping_pong_buffer_iteration

        
        if(trace_size > 0):
            # Core and memory traces of both compute tiles. The trace flows and their
            # packet ids are inserted by the compiler (-aie-insert-trace-flows); the
            # trace buffer is appended as the 5th runtime-sequence argument.
            configure_trace(
                [ComputeTile_0_3, ComputeTile_0_2],
                coretile_events=[
                    CoreEvent.INSTR_EVENT_0,   # event0(): iteration phase markers
                    CoreEvent.INSTR_EVENT_1,   # event1(): end of an iteration
                    CoreEvent.INSTR_VECTOR,
                    PortEvent(CoreEvent.PORT_RUNNING_0, WireBundle.DMA, 0, True),   # S2MM 0
                    PortEvent(CoreEvent.PORT_RUNNING_1, WireBundle.DMA, 0, False),  # MM2S 0
                    PortEvent(CoreEvent.PORT_RUNNING_2, WireBundle.DMA, 1, True),   # S2MM 1
                    CoreEvent.LOCK_STALL,
                    CoreEvent.STREAM_STALL,
                ],
                coremem_events=[
                    MemEvent.CONFLICT_DM_BANK_0,
                    MemEvent.CONFLICT_DM_BANK_1,
                    MemEvent.CONFLICT_DM_BANK_2,
                    MemEvent.CONFLICT_DM_BANK_3,
                    MemEvent.CONFLICT_DM_BANK_4,
                    MemEvent.CONFLICT_DM_BANK_5,
                    MemEvent.CONFLICT_DM_BANK_6,
                    MemEvent.CONFLICT_DM_BANK_7,
                ],
            )

        # leave first 6(0-5) packet id for tracing
        packetflow( 6, source=ShimTile_0, source_port=WireBundle.DMA, source_channel=0, 
                   dests={"dest": ComputeTile_0_3, "port": WireBundle.DMA, "channel": 0}
                   )
        # Shimtile TilControl -> Computile_0_3
        packetflow(pkt_id=7, source=ShimTile_0, source_port=WireBundle.TileControl, source_channel=0,
                   dests={"dest": ComputeTile_0_3, "port": WireBundle.DMA, "channel": 1}
                   )
        #CT_0_3 -> Shimtile Tilecontrol
        packetflow(pkt_id=8, source=ComputeTile_0_3, source_port=WireBundle.DMA, source_channel=0,
                   dests={"dest": ShimTile_0, "port": WireBundle.TileControl, "channel": 0},
                   priority_route = True
                   )
        # output ping-pong form CT_0_2
        packetflow(pkt_id=9, source=ComputeTile_0_2, source_port=WireBundle.DMA, source_channel=0,
                    dests={"dest": ShimTile_0, "port": WireBundle.DMA, "channel": 1},
                   priority_route = True
                   ) 
        # only one should be sufficient for now?TODO, since we are compute Bound anyway 
        packetflow( 10, source=ShimTile_0, source_port=WireBundle.DMA, source_channel=1, 
                   dests={"dest": ComputeTile_0_2, "port": WireBundle.DMA, "channel": 0}
                   )
        


     
        shim_dma_allocation("in_SHM_CT_0_3_0", ShimTile_0, DMAChannelDir.MM2S, 0)        
        shim_dma_allocation("out_CT_0_2_SHM", ShimTile_0, DMAChannelDir.S2MM, 1)
        shim_dma_allocation("in_SHM_CT_0_3_1", ShimTile_0, DMAChannelDir.MM2S, 1)

        @runtime_sequence(np.ndarray[(matrix_size, ), dtype_in], np.ndarray[(matrix_size, ), dtype_out], np.ndarray[(data_flow_in_size,), dtype_in], np.ndarray[(data_flow_out_size,), dtype_out]  )
        def sequence(A,B, in_buf, out_buf):
            # # work balance module
            # npu_maskwrite32(address=0x0000032000, column=0, row=2, value=0, mask=1) # NOTE: the place of it is crucial
            # npu_maskwrite32(address=0x0000032000, column=0, row=3, value=0, mask=1)            
            # # # set the enable events
            # npu_maskwrite32(address=0x0000032008, column=0, row=2, value=122, mask=0x7F) # NOTE: the place of it is crucial
            # npu_maskwrite32(address=0x0000032008, column=0, row=3, value=122, mask=0x7F)

            if(trace_size > 0):
                start_trace(trace_size=trace_size, egress_shim_col=1)
            # changes 
            # MM2S 0 sending input iteration data only
            
            # MM2S 1 sends C1_DSW, ABCD matrixes
            # version of DMA transmit data without doing data reordering(should be done by host already)
            
            # repalce npu_dam_memcpy_nd with manual setp
            #npu_write32(address=0x1d000, column=0, row=0, value= C1_DSW_buffer_size+A_B_C_D_buffer_size )
            npu_write32(address=0x1d004, column=0, row=0, value=0)
            npu_write32(address=0x1d008, column=0, row=0, value= (1<<30) | (6<<19) | (0<<16))
            npu_write32(address=0x1d00C, column=0, row=0, value=0)
            npu_write32(address=0x1d010, column=0, row=0, value= (2<<30))
            npu_write32(address=0x1d014, column=0, row=0, value=0)
            npu_write32(address=0x1d018, column=0, row=0, value=0)
            npu_write32(address=0x1d01C, column=0, row=0, value=0x2000000)
            
            npu_address_patch (addr = 0x1d004 , arg_idx = 0 , arg_plus = 0 ) # argidx=0, since is A, arg_puls=0 for zero offset
            npu_maskwrite32(address=0x1d210, column=0, row=0, mask=0xF00,  value=(SHIMTILE_0_CONTROL_ID<<8))
            #npu_write32(address=0x1D214, column=0, row=0, value=0x0) #trigger by CT_03 through control packet
            
            
            # now, push to MM2S-0
            # npu_dma_memcpy_nd(
            #     metadata="in_SHM_CT_0_3_0",
            #     bd_id=0,
            #     mem=A, offsets=[0,0,0,0], 
            #     sizes = [  1,1,1, C1_DSW_buffer_size+A_B_C_D_buffer_size],
            #     strides= [ 0,0,0,1 ],
            #     packet=(0,6)                  
            # )
            
            # enable core access to bus
            npu_maskwrite32(address=0x32038, column=0, row=2, value=0x1, mask=0x1) # NOTE: the place of it is crucial
            npu_maskwrite32(address=0x32038, column=0, row=3, value=0x1, mask=0x1)

            npu_dma_memcpy_nd(metadata="in_SHM_CT_0_3_1", bd_id=1, mem=in_buf, offsets=[0,0,0,0], 
                                     sizes=[1,1,1, data_flow_in_size ], strides=[0,0,0,1], packet=(0,10))
            
            npu_dma_memcpy_nd(metadata="out_CT_0_2_SHM", bd_id=3, mem=out_buf, offsets=[0,0,0,0], sizes=[1,1,1, data_flow_out_size], 
                                     strides=[0,0,0,1], issue_token=True)

            npu_dma_wait("out_CT_0_2_SHM")

with mlir_mod_ctx() as ctx:
    single_mat_vect_mult()
    res = ctx.module.operation.verify()
    if res == True:
        print(ctx.module)
    else:
        print(res)
