// V6 width candidate; 31-bit signed accumulator, 32-bit sign-extended output. HDL unverified.
// Candidate RTL. Explicit command and data handshakes; no external dependencies.
module gemv16_narrow(input wire clk,rst,start, input wire [15:0] length,mask,
 input wire valid, input wire signed [7:0] x, input wire [127:0] weights,
 output wire ready, output reg busy,done, output reg [511:0] result);
 reg [15:0] remaining, active_mask;
 assign ready=busy && !rst;
 always @(posedge clk) begin
  if(rst) begin busy<=0;done<=0;remaining<=0;active_mask<=0;end
  else begin
   done<=0;
   if(!busy && start && length!=0 && mask!=0) begin busy<=1;remaining<=length;active_mask<=mask;end
   else if(ready && valid) begin
    remaining<=remaining-1'b1;
    if(remaining==1) begin busy<=0;done<=1;end
   end
  end
 end
 genvar i;
 generate for(i=0;i<16;i=i+1) begin: lane
  reg signed [30:0] acc;
  wire signed [7:0] w=weights[8*i+:8];
  wire signed [15:0] p=x*w;
  wire signed [30:0] s=acc+{{15{p[15]}},p};
  always @(posedge clk) begin
   if(rst) begin acc<=0;result[32*i+:32]<=0;end
   else if(!busy && start && length!=0 && mask!=0) acc<=0;
   else if(ready && valid) begin
    if(active_mask[i]) acc<=s;
    if(remaining==1) result[32*i+:32]<=active_mask[i]?{s[30],s}:32'd0;
   end
  end
 end endgenerate
endmodule
